import { decideUpload } from "./decide";
import { indexKey, objectKey } from "./keys";
import { log } from "./log";
import { collectAttachments } from "./pagination";
import type {
  Attachment,
  BackupIndex,
  BackupOptions,
  BackupSummary,
  FireflyApi,
  IndexEntry,
  ObjectStore,
  TransactionInfo,
} from "./types";

const indexById = (index: BackupIndex | null): Map<string, IndexEntry> => {
  const map = new Map<string, IndexEntry>();
  for (const entry of index?.attachments ?? []) {
    map.set(entry.id, entry);
  }
  return map;
};

const metadataFor = (attachment: Attachment): Record<string, string> => {
  const metadata: Record<string, string> = {
    "firefly-id": attachment.id,
    "firefly-size": String(attachment.size),
  };
  if (attachment.md5) metadata["firefly-md5"] = attachment.md5;
  if (attachment.updated_at) metadata["firefly-updated-at"] = attachment.updated_at;
  if (attachment.mime) metadata["firefly-mime"] = attachment.mime;
  return metadata;
};

async function lookupTransaction(
  firefly: FireflyApi,
  attachment: Attachment,
  previous: IndexEntry | undefined,
  cache: Map<string, TransactionInfo | null>,
  enabled: boolean,
): Promise<TransactionInfo | null> {
  if (!enabled) return previous?.transaction ?? null;
  if (attachment.attachable_type !== "TransactionJournal" || !attachment.attachable_id) {
    return null;
  }
  if (previous?.transaction && previous.updated_at === attachment.updated_at) {
    return previous.transaction;
  }
  const journalId = attachment.attachable_id;
  if (cache.has(journalId)) return cache.get(journalId) ?? null;
  const info = await firefly.lookupJournal(journalId);
  cache.set(journalId, info);
  return info;
}

/**
 * One backup pass: list every Firefly attachment, upload new or changed files,
 * rewrite index.json, and optionally prune objects whose attachments are gone.
 */
export async function runBackup(
  firefly: FireflyApi,
  store: ObjectStore,
  options: BackupOptions,
): Promise<BackupSummary> {
  const started = options.now ?? new Date();
  const manifestKey = indexKey(options.prefix);
  const previousIndex = await store.getJson<BackupIndex>(manifestKey);
  const previous = indexById(previousIndex);

  log.info(
    `Listing attachments from ${options.fireflyUrl} (page size ${options.pageSize}` +
      `${options.dryRun ? ", dry-run" : ""}) ...`,
  );
  const attachments = await collectAttachments(
    (page, limit) => firefly.listPage(page, limit),
    options.pageSize,
  );
  log.info(`Found ${attachments.length} attachment(s) in Firefly III.`);

  const summary: BackupSummary = {
    uploaded: 0,
    skipped: 0,
    failed: 0,
    pruned: 0,
    dryRun: options.dryRun,
  };

  const nextEntries: IndexEntry[] = [];
  const journalCache = new Map<string, TransactionInfo | null>();
  const liveIds = new Set<string>();

  for (const attachment of attachments) {
    liveIds.add(attachment.id);
    const key = objectKey(options.prefix, attachment);
    const prior = previous.get(attachment.id);

    try {
      const objectExists = prior?.key === key ? await store.exists(key) : false;
      const decision = decideUpload(attachment, prior, key, objectExists);

      let transaction: TransactionInfo | null = prior?.transaction ?? null;
      try {
        transaction = await lookupTransaction(
          firefly,
          attachment,
          prior,
          journalCache,
          options.lookupTransactions,
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log.warn(`Transaction lookup failed for attachment ${attachment.id}: ${message}`);
      }

      if (!decision.upload) {
        summary.skipped += 1;
        log.info(`SKIP id=${attachment.id} key=${key} reason=${decision.reason}`);
        nextEntries.push({
          ...attachment,
          key,
          backed_up_at: prior?.backed_up_at ?? started.toISOString(),
          transaction,
        });
        continue;
      }

      if (options.dryRun) {
        summary.uploaded += 1;
        log.info(`WOULD UPLOAD id=${attachment.id} key=${key} reason=${decision.reason} size=${attachment.size}`);
        nextEntries.push({
          ...attachment,
          key,
          backed_up_at: started.toISOString(),
          transaction,
        });
        continue;
      }

      const file = await firefly.download(attachment.id);
      await store.putObject(key, file.body, {
        contentType: attachment.mime || file.contentType || "application/octet-stream",
        metadata: metadataFor(attachment),
      });
      summary.uploaded += 1;
      log.info(
        `UPLOAD id=${attachment.id} key=${key} reason=${decision.reason} bytes=${file.body.length}`,
      );
      nextEntries.push({
        ...attachment,
        key,
        backed_up_at: started.toISOString(),
        transaction,
      });
    } catch (error) {
      summary.failed += 1;
      const message = error instanceof Error ? error.message : String(error);
      log.error(`FAIL id=${attachment.id} key=${key}: ${message}`);
      if (prior) nextEntries.push(prior);
    }
  }

  if (options.pruneDeleted) {
    const stale = [...previous.values()].filter((entry) => !liveIds.has(entry.id));
    if (stale.length === 0) {
      log.info("PRUNE: nothing to remove.");
    } else if (options.dryRun) {
      summary.pruned = stale.length;
      for (const entry of stale) {
        log.info(`WOULD PRUNE id=${entry.id} key=${entry.key}`);
      }
    } else {
      const keys = stale.map((entry) => entry.key);
      summary.pruned = await store.deleteMany(keys);
      for (const entry of stale) {
        log.info(`PRUNE id=${entry.id} key=${entry.key}`);
      }
    }
  } else {
    const leftover = [...previous.values()].filter((entry) => !liveIds.has(entry.id));
    if (leftover.length > 0) {
      log.info(
        `Keeping ${leftover.length} object(s) whose attachments are gone from Firefly III ` +
          `(set PRUNE_DELETED=true to delete them).`,
      );
      nextEntries.push(...leftover);
    }
  }

  const index: BackupIndex = {
    generated_at: started.toISOString(),
    firefly_url: options.fireflyUrl,
    attachment_count: nextEntries.length,
    attachments: nextEntries.sort((a, b) => Number(a.id) - Number(b.id) || a.id.localeCompare(b.id)),
  };

  if (options.dryRun) {
    log.info(`WOULD WRITE ${manifestKey} with ${index.attachment_count} attachment(s).`);
  } else {
    await store.putJson(manifestKey, index);
    log.info(`Wrote ${manifestKey} with ${index.attachment_count} attachment(s).`);
  }

  log.info(
    `Summary: uploaded=${summary.uploaded} skipped=${summary.skipped} failed=${summary.failed} ` +
      `pruned=${summary.pruned} dry_run=${summary.dryRun}`,
  );
  return summary;
}

import { runBackup } from "./backup";
import { Bucket } from "./bucket";
import { loadEnv } from "./env";
import { FireflyClient } from "./firefly";
import { log } from "./log";

/**
 * Entry point for a Railway cron service: perform one backup, then exit.
 * Exit codes: 0 success, 1 backup failed or some attachments failed, 3 unexpected error.
 */
const exit = (code: number): void => {
  process.exitCode = code;
  setTimeout(() => process.exit(code), 500).unref();
};

process.on("unhandledRejection", (reason) => {
  log.error(`FATAL unhandled rejection: ${reason instanceof Error ? reason.message : String(reason)}`);
  exit(3);
});
process.on("uncaughtException", (error) => {
  log.error(`FATAL uncaught exception: ${error.message}`);
  exit(3);
});

const main = async (): Promise<number> => {
  const env = loadEnv();
  log.info(
    `Backup starting: firefly=${env.FIREFLY_URL} bucket=${env.S3_BUCKET} ` +
      `prefix=${env.S3_PREFIX || "<root>"} dry_run=${env.DRY_RUN} prune_deleted=${env.PRUNE_DELETED}`,
  );

  const firefly = new FireflyClient({
    baseUrl: env.FIREFLY_URL,
    token: env.FIREFLY_PAT,
    timeoutMs: env.HTTP_TIMEOUT_MS,
    maxRetries: env.HTTP_MAX_RETRIES,
    retryBaseMs: env.HTTP_RETRY_BASE_MS,
    debug: env.DEBUG,
  });

  const bucket = new Bucket({
    bucket: env.S3_BUCKET,
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
  });

  try {
    const summary = await runBackup(firefly, bucket, {
      prefix: env.S3_PREFIX,
      fireflyUrl: env.FIREFLY_URL,
      pageSize: env.FIREFLY_PAGE_SIZE,
      dryRun: env.DRY_RUN,
      pruneDeleted: env.PRUNE_DELETED,
      lookupTransactions: env.LOOKUP_TRANSACTIONS,
    });
    return summary.failed > 0 ? 1 : 0;
  } finally {
    bucket.destroy();
  }
};

main()
  .then((code) => {
    if (code === 0) log.info("Backup finished successfully.");
    else log.error("Backup finished with attachment failures.");
    exit(code);
  })
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    log.error(`BACKUP FAILED: ${message}`);
    exit(1);
  });

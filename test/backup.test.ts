import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runBackup } from "../src/backup";
import type { BackupIndex } from "../src/types";
import { attachment, FakeFirefly, MemoryStore } from "./helpers";

const options = {
  prefix: "firefly",
  fireflyUrl: "https://firefly.example",
  pageSize: 50,
  dryRun: false,
  pruneDeleted: false,
  lookupTransactions: true,
  now: new Date("2026-03-20T03:00:00.000Z"),
};

describe("runBackup", () => {
  it("uploads new attachments, writes index.json, and looks up the journal once", async () => {
    const firefly = new FakeFirefly();
    firefly.pages = [
      {
        attachments: [
          attachment({ id: "1", attachable_id: "99" }),
          attachment({ id: "2", filename: "photo.jpg", attachable_id: "99" }),
        ],
        pagination: { current_page: 1, total_pages: 1 },
      },
    ];
    const store = new MemoryStore();

    const summary = await runBackup(firefly, store, options);

    assert.equal(summary.uploaded, 2);
    assert.equal(summary.skipped, 0);
    assert.equal(summary.failed, 0);
    assert.equal(store.objects.has("firefly/2026/03/1-receipt.pdf"), true);
    assert.equal(store.objects.has("firefly/2026/03/2-photo.jpg"), true);
    assert.deepEqual(firefly.journalCalls, ["99"]);

    const index = (await store.getJson<BackupIndex>("firefly/index.json"))!;
    assert.equal(index.attachment_count, 2);
    assert.equal(index.attachments[0].transaction?.description, "Groceries");
  });

  it("skips unchanged attachments on the next run", async () => {
    const firefly = new FakeFirefly();
    firefly.pages = [
      {
        attachments: [attachment({ id: "1" })],
        pagination: { current_page: 1, total_pages: 1 },
      },
    ];
    const store = new MemoryStore();
    await runBackup(firefly, store, options);

    firefly.downloadCalls = [];
    const summary = await runBackup(firefly, store, options);
    assert.equal(summary.skipped, 1);
    assert.equal(summary.uploaded, 0);
    assert.deepEqual(firefly.downloadCalls, []);
  });

  it("re-uploads when Firefly reports a new md5", async () => {
    const firefly = new FakeFirefly();
    firefly.pages = [
      {
        attachments: [attachment({ id: "1", md5: "aaa" })],
        pagination: { current_page: 1, total_pages: 1 },
      },
    ];
    const store = new MemoryStore();
    await runBackup(firefly, store, options);

    firefly.pages[0].attachments = [attachment({ id: "1", md5: "bbb", size: 180 })];
    firefly.downloads.set("1", Buffer.from("changed"));
    const summary = await runBackup(firefly, store, options);
    assert.equal(summary.uploaded, 1);
    assert.equal(store.objects.get("firefly/2026/03/1-receipt.pdf")?.body.toString(), "changed");
  });

  it("continues after a single download failure and reports it", async () => {
    const firefly = new FakeFirefly();
    firefly.pages = [
      {
        attachments: [attachment({ id: "1" }), attachment({ id: "2", filename: "ok.pdf" })],
        pagination: { current_page: 1, total_pages: 1 },
      },
    ];
    firefly.failDownload.add("1");
    const store = new MemoryStore();

    const summary = await runBackup(firefly, store, options);
    assert.equal(summary.failed, 1);
    assert.equal(summary.uploaded, 1);
    assert.equal(store.objects.has("firefly/2026/03/2-ok.pdf"), true);
  });

  it("does not write or download during a dry run", async () => {
    const firefly = new FakeFirefly();
    firefly.pages = [
      {
        attachments: [attachment({ id: "1" })],
        pagination: { current_page: 1, total_pages: 1 },
      },
    ];
    const store = new MemoryStore();
    const summary = await runBackup(firefly, store, { ...options, dryRun: true });
    assert.equal(summary.uploaded, 1);
    assert.equal(summary.dryRun, true);
    assert.deepEqual(firefly.downloadCalls, []);
    assert.equal(store.objects.size, 0);
  });

  it("keeps deleted attachments unless PRUNE_DELETED is set", async () => {
    const store = new MemoryStore();
    store.seedIndex({
      generated_at: "2026-03-01T00:00:00.000Z",
      firefly_url: "https://firefly.example",
      attachment_count: 1,
      attachments: [
        {
          ...attachment({ id: "9" }),
          key: "firefly/2026/03/9-receipt.pdf",
          backed_up_at: "2026-03-01T00:00:00.000Z",
        },
      ],
    });

    const firefly = new FakeFirefly();
    firefly.pages = [{ attachments: [], pagination: { current_page: 1, total_pages: 1 } }];

    const kept = await runBackup(firefly, store, options);
    assert.equal(kept.pruned, 0);
    assert.equal(store.objects.has("firefly/2026/03/9-receipt.pdf"), true);

    const pruned = await runBackup(firefly, store, { ...options, pruneDeleted: true });
    assert.equal(pruned.pruned, 1);
    assert.equal(store.objects.has("firefly/2026/03/9-receipt.pdf"), false);
  });
});

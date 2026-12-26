import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decideUpload } from "../src/decide";
import type { IndexEntry } from "../src/types";
import { attachment } from "./helpers";

const previous = (overrides: Partial<IndexEntry> = {}): IndexEntry => ({
  ...attachment(),
  key: "firefly/2026/03/12-receipt.pdf",
  backed_up_at: "2026-03-16T03:00:00.000Z",
  ...overrides,
});

describe("decideUpload", () => {
  it("uploads when the attachment has never been backed up", () => {
    assert.deepEqual(decideUpload(attachment(), undefined, "firefly/2026/03/12-receipt.pdf", false), {
      upload: true,
      reason: "missing",
    });
  });

  it("skips when md5 and size match and the object is present", () => {
    assert.deepEqual(
      decideUpload(attachment(), previous(), "firefly/2026/03/12-receipt.pdf", true),
      { upload: false, reason: "unchanged" },
    );
  });

  it("re-uploads when the md5 changed", () => {
    assert.deepEqual(
      decideUpload(attachment({ md5: "ffff" }), previous(), "firefly/2026/03/12-receipt.pdf", true),
      { upload: true, reason: "changed" },
    );
  });

  it("re-uploads when the size changed even if md5 is missing", () => {
    assert.deepEqual(
      decideUpload(
        attachment({ md5: null, size: 250 }),
        previous({ md5: null }),
        "firefly/2026/03/12-receipt.pdf",
        true,
      ),
      { upload: true, reason: "changed" },
    );
  });

  it("re-uploads when the key would change", () => {
    assert.deepEqual(
      decideUpload(
        attachment({ filename: "renamed.pdf" }),
        previous(),
        "firefly/2026/03/12-renamed.pdf",
        true,
      ),
      { upload: true, reason: "relocated" },
    );
  });

  it("re-uploads when the index entry exists but the object is gone", () => {
    assert.deepEqual(
      decideUpload(attachment(), previous(), "firefly/2026/03/12-receipt.pdf", false),
      { upload: true, reason: "object-missing" },
    );
  });
});

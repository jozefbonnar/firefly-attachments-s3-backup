import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { indexKey, objectKey, sanitiseFilename } from "../src/keys";

describe("sanitiseFilename", () => {
  it("strips directories and replaces unsafe characters", () => {
    assert.equal(sanitiseFilename("../../etc/passwd", "1"), "passwd");
    assert.equal(sanitiseFilename("March receipt (final).pdf", "2"), "March_receipt_final_.pdf");
  });

  it("falls back when the name is empty after cleaning", () => {
    assert.equal(sanitiseFilename("???", "44"), "attachment-44");
  });

  it("keeps a short extension when truncating", () => {
    const long = `${"a".repeat(200)}.pdf`;
    const result = sanitiseFilename(long, "9");
    assert.equal(result.endsWith(".pdf"), true);
    assert.equal(result.length <= 120, true);
  });
});

describe("objectKey", () => {
  it("builds a browsable year/month key", () => {
    assert.equal(
      objectKey("firefly-attachments", {
        id: "12",
        filename: "receipt.pdf",
        created_at: "2026-03-15T10:00:00+00:00",
      }),
      "firefly-attachments/2026/03/12-receipt.pdf",
    );
  });

  it("omits an empty prefix and handles missing dates", () => {
    assert.equal(
      objectKey("", { id: "7", filename: "scan.png", created_at: null }),
      "undated/00/7-scan.png",
    );
  });

  it("places the index next to the files", () => {
    assert.equal(indexKey("firefly-attachments"), "firefly-attachments/index.json");
    assert.equal(indexKey(""), "index.json");
  });
});

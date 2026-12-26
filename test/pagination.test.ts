import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { collectAttachments, nextPageNumber } from "../src/pagination";
import { parseAttachment, parseAttachmentPage } from "../src/parse";
import { attachment } from "./helpers";

describe("parseAttachment", () => {
  it("reads Firefly's hash field as md5", () => {
    const parsed = parseAttachment({
      id: "5",
      attributes: {
        filename: "bill.pdf",
        hash: "deadbeef",
        size: 12,
        mime: "application/pdf",
        attachable_type: "Bill",
        attachable_id: "3",
        created_at: "2026-01-02T00:00:00+00:00",
        updated_at: "2026-01-02T00:00:00+00:00",
      },
    });
    assert.equal(parsed.md5, "deadbeef");
    assert.equal(parsed.filename, "bill.pdf");
  });

  it("still accepts the older md5 field", () => {
    const parsed = parseAttachment({
      type: "attachments",
      id: "8",
      attributes: { filename: "a.png", md5: "abc", size: 4 },
    });
    assert.equal(parsed.md5, "abc");
  });
});

describe("pagination", () => {
  it("uses total_pages from Firefly meta", () => {
    const page = parseAttachmentPage({
      data: [{ id: "1", attributes: { filename: "a.pdf", size: 1 } }],
      meta: { pagination: { current_page: 1, total_pages: 3, per_page: 50 } },
      links: { next: "https://firefly.example/api/v1/attachments?page=2" },
    });
    assert.equal(nextPageNumber(page, 1, 50), 2);
    assert.equal(nextPageNumber({ ...page, pagination: { current_page: 3, total_pages: 3 } }, 3, 50), null);
  });

  it("falls back to links.next and then a full page", () => {
    assert.equal(
      nextPageNumber({ attachments: [attachment()], nextLink: "https://example/page=2" }, 1, 50),
      2,
    );
    assert.equal(nextPageNumber({ attachments: [attachment(), attachment({ id: "13" })] }, 1, 2), 2);
    assert.equal(nextPageNumber({ attachments: [attachment()] }, 1, 2), null);
  });

  it("walks every page and de-duplicates ids", async () => {
    const pages = [
      {
        attachments: [attachment({ id: "1" }), attachment({ id: "2" })],
        pagination: { current_page: 1, total_pages: 2 },
      },
      {
        attachments: [attachment({ id: "2" }), attachment({ id: "3" })],
        pagination: { current_page: 2, total_pages: 2 },
      },
    ];
    const calls: number[] = [];
    const all = await collectAttachments(async (page) => {
      calls.push(page);
      return pages[page - 1];
    }, 2);
    assert.deepEqual(calls, [1, 2]);
    assert.deepEqual(
      all.map((item) => item.id),
      ["1", "2", "3"],
    );
  });
});

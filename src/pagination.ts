import type { AttachmentPage, PaginationMeta } from "./types";

/**
 * Decide the next Firefly attachments page.
 * Prefers meta.pagination.total_pages, then links.next, then a full-page heuristic.
 * Returns null when the current page is the last one.
 */
export const nextPageNumber = (
  page: AttachmentPage,
  currentPage: number,
  pageSize: number,
): number | null => {
  const meta: PaginationMeta | undefined = page.pagination;
  if (meta?.total_pages != null && Number.isFinite(meta.total_pages)) {
    return currentPage < meta.total_pages ? currentPage + 1 : null;
  }
  if (page.nextLink) {
    return currentPage + 1;
  }
  if (page.attachments.length >= pageSize && page.attachments.length > 0) {
    return currentPage + 1;
  }
  return null;
};

export async function collectAttachments(
  listPage: (page: number, limit: number) => Promise<AttachmentPage>,
  pageSize: number,
): Promise<AttachmentPage["attachments"]> {
  const all: AttachmentPage["attachments"] = [];
  const seen = new Set<string>();
  let page = 1;

  for (;;) {
    const result = await listPage(page, pageSize);
    for (const attachment of result.attachments) {
      if (seen.has(attachment.id)) continue;
      seen.add(attachment.id);
      all.push(attachment);
    }
    const next = nextPageNumber(result, page, pageSize);
    if (next == null) break;
    if (next <= page) {
      throw new Error(`Firefly pagination did not advance past page ${page}.`);
    }
    page = next;
    if (page > 10_000) {
      throw new Error("Firefly pagination exceeded 10000 pages; aborting.");
    }
  }

  return all;
}

const MAX_FILENAME = 120;

/** Make a Firefly filename safe to use as a single S3 key segment. */
export const sanitiseFilename = (filename: string, attachmentId: string): string => {
  const base = filename.replace(/\\/g, "/").split("/").pop() ?? "";
  const cleaned = base
    .normalize("NFKD")
    .replace(/[^\w.\-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^[._-]+|[._-]+$/g, "");

  const fallback = `attachment-${attachmentId}`;
  if (!cleaned) return fallback;

  if (cleaned.length <= MAX_FILENAME) return cleaned;

  const dot = cleaned.lastIndexOf(".");
  if (dot > 0 && cleaned.length - dot <= 12) {
    const ext = cleaned.slice(dot);
    return `${cleaned.slice(0, MAX_FILENAME - ext.length)}${ext}`;
  }
  return cleaned.slice(0, MAX_FILENAME);
};

const yearMonth = (createdAt: string | null): { year: string; month: string } => {
  if (createdAt) {
    const date = new Date(createdAt);
    if (!Number.isNaN(date.getTime())) {
      return {
        year: String(date.getUTCFullYear()),
        month: String(date.getUTCMonth() + 1).padStart(2, "0"),
      };
    }
  }
  return { year: "undated", month: "00" };
};

const joinKey = (...parts: string[]): string => parts.filter((part) => part.length > 0).join("/");

/** `{prefix}/{YYYY}/{MM}/{attachment_id}-{sanitised filename}` */
export const objectKey = (
  prefix: string,
  attachment: { id: string; filename: string; created_at: string | null },
): string => {
  const { year, month } = yearMonth(attachment.created_at);
  const name = `${attachment.id}-${sanitiseFilename(attachment.filename, attachment.id)}`;
  return joinKey(prefix, year, month, name);
};

export const indexKey = (prefix: string): string => joinKey(prefix, "index.json");

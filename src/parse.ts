import type { Attachment, AttachmentPage, PaginationMeta, TransactionInfo } from "./types";

const asString = (value: unknown): string | null => {
  if (value == null) return null;
  const text = String(value).trim();
  return text.length > 0 ? text : null;
};

const asNumber = (value: unknown): number => {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** Accept both the current `hash` field and older `md5` payloads. */
export const parseAttachment = (raw: unknown): Attachment => {
  if (!raw || typeof raw !== "object") {
    throw new Error("Attachment payload is not an object.");
  }
  const record = raw as Record<string, unknown>;
  const attributes = (record.attributes && typeof record.attributes === "object"
    ? record.attributes
    : record) as Record<string, unknown>;
  const id = asString(record.id) ?? asString(attributes.id);
  if (!id) {
    throw new Error("Attachment payload is missing an id.");
  }

  return {
    id,
    filename: asString(attributes.filename) ?? `attachment-${id}`,
    title: asString(attributes.title),
    mime: asString(attributes.mime),
    size: asNumber(attributes.size),
    md5: asString(attributes.md5) ?? asString(attributes.hash),
    attachable_type: asString(attributes.attachable_type),
    attachable_id: asString(attributes.attachable_id),
    created_at: asString(attributes.created_at),
    updated_at: asString(attributes.updated_at),
  };
};

export const parseAttachmentPage = (payload: unknown): AttachmentPage => {
  if (!payload || typeof payload !== "object") {
    throw new Error("Firefly attachments response is not an object.");
  }
  const body = payload as Record<string, unknown>;
  const data = Array.isArray(body.data) ? body.data : [];
  const meta = body.meta && typeof body.meta === "object" ? (body.meta as Record<string, unknown>) : {};
  const pagination = meta.pagination && typeof meta.pagination === "object"
    ? (meta.pagination as PaginationMeta)
    : undefined;
  const links = body.links && typeof body.links === "object" ? (body.links as Record<string, unknown>) : {};

  return {
    attachments: data.map(parseAttachment),
    pagination,
    nextLink: typeof links.next === "string" ? links.next : null,
  };
};

export const parseTransaction = (payload: unknown, journalId: string): TransactionInfo | null => {
  if (!payload || typeof payload !== "object") return null;
  const body = payload as Record<string, unknown>;
  const data = body.data && typeof body.data === "object" ? (body.data as Record<string, unknown>) : body;
  const groupId = asString(data.id) ?? "";
  const attributes = data.attributes && typeof data.attributes === "object"
    ? (data.attributes as Record<string, unknown>)
    : {};
  const splits = Array.isArray(attributes.transactions) ? attributes.transactions : [];

  const match = splits.find((split) => {
    if (!split || typeof split !== "object") return false;
    return asString((split as Record<string, unknown>).transaction_journal_id) === journalId;
  }) as Record<string, unknown> | undefined;

  const chosen = match ?? (splits[0] && typeof splits[0] === "object" ? (splits[0] as Record<string, unknown>) : undefined);
  if (!chosen && !groupId) return null;

  return {
    journal_id: journalId,
    group_id: groupId,
    date: chosen ? asString(chosen.date) : asString(attributes.date),
    description: chosen
      ? asString(chosen.description) ?? asString(attributes.group_title)
      : asString(attributes.group_title),
  };
};

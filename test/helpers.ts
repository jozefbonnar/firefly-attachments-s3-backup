import type {
  Attachment,
  AttachmentPage,
  BackupIndex,
  FireflyApi,
  ObjectStore,
  PutObjectOptions,
  TransactionInfo,
} from "../src/types";

export const attachment = (overrides: Partial<Attachment> = {}): Attachment => ({
  id: "12",
  filename: "receipt.pdf",
  title: "Receipt",
  mime: "application/pdf",
  size: 100,
  md5: "abc123",
  attachable_type: "TransactionJournal",
  attachable_id: "99",
  created_at: "2026-03-15T10:00:00+00:00",
  updated_at: "2026-03-15T10:00:00+00:00",
  ...overrides,
});

export class MemoryStore implements ObjectStore {
  objects = new Map<string, { body: Buffer; options?: PutObjectOptions }>();
  json = new Map<string, unknown>();

  async getJson<T>(key: string): Promise<T | null> {
    if (this.json.has(key)) return this.json.get(key) as T;
    const stored = this.objects.get(key);
    if (!stored) return null;
    return JSON.parse(stored.body.toString("utf8")) as T;
  }

  async putJson(key: string, value: unknown): Promise<void> {
    this.json.set(key, value);
    this.objects.set(key, { body: Buffer.from(JSON.stringify(value), "utf8") });
  }

  async putObject(key: string, body: Buffer, options?: PutObjectOptions): Promise<void> {
    this.objects.set(key, { body, options });
  }

  async exists(key: string): Promise<boolean> {
    return this.objects.has(key);
  }

  async deleteMany(keys: string[]): Promise<number> {
    let deleted = 0;
    for (const key of keys) {
      if (this.objects.delete(key)) deleted += 1;
      this.json.delete(key);
    }
    return deleted;
  }

  seedIndex(index: BackupIndex, prefix = "firefly"): void {
    const key = prefix ? `${prefix}/index.json` : "index.json";
    this.json.set(key, index);
    for (const entry of index.attachments) {
      this.objects.set(entry.key, { body: Buffer.from("old") });
    }
  }
}

export class FakeFirefly implements FireflyApi {
  pages: AttachmentPage[] = [];
  downloads = new Map<string, Buffer>();
  journals = new Map<string, TransactionInfo | null>();
  listCalls: Array<{ page: number; limit: number }> = [];
  downloadCalls: string[] = [];
  journalCalls: string[] = [];
  failDownload = new Set<string>();

  async listPage(page: number, limit: number): Promise<AttachmentPage> {
    this.listCalls.push({ page, limit });
    const found = this.pages[page - 1];
    if (!found) {
      return { attachments: [], pagination: { current_page: page, total_pages: this.pages.length } };
    }
    return found;
  }

  async download(id: string): Promise<{ body: Buffer; contentType?: string }> {
    this.downloadCalls.push(id);
    if (this.failDownload.has(id)) {
      throw new Error(`download failed for ${id}`);
    }
    return { body: this.downloads.get(id) ?? Buffer.from(`file-${id}`), contentType: "application/pdf" };
  }

  async lookupJournal(journalId: string): Promise<TransactionInfo | null> {
    this.journalCalls.push(journalId);
    return this.journals.get(journalId) ?? {
      journal_id: journalId,
      group_id: "40",
      date: "2026-03-15T00:00:00+00:00",
      description: "Groceries",
    };
  }
}

export interface TransactionInfo {
  journal_id: string;
  group_id: string;
  date: string | null;
  description: string | null;
}

export interface Attachment {
  id: string;
  filename: string;
  title: string | null;
  mime: string | null;
  size: number;
  md5: string | null;
  attachable_type: string | null;
  attachable_id: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface PaginationMeta {
  total?: number;
  count?: number;
  per_page?: number;
  current_page?: number;
  total_pages?: number;
}

export interface AttachmentPage {
  attachments: Attachment[];
  pagination?: PaginationMeta;
  nextLink?: string | null;
}

export interface IndexEntry extends Attachment {
  key: string;
  backed_up_at: string;
  transaction?: TransactionInfo | null;
}

export interface BackupIndex {
  generated_at: string;
  firefly_url: string;
  attachment_count: number;
  attachments: IndexEntry[];
}

export type UploadReason = "missing" | "changed" | "relocated" | "object-missing";

export interface UploadDecision {
  upload: boolean;
  reason: UploadReason | "unchanged";
}

export interface PutObjectOptions {
  contentType?: string;
  metadata?: Record<string, string>;
}

export interface FireflyApi {
  listPage(page: number, limit: number): Promise<AttachmentPage>;
  download(id: string): Promise<{ body: Buffer; contentType?: string }>;
  lookupJournal(journalId: string): Promise<TransactionInfo | null>;
}

export interface ObjectStore {
  getJson<T>(key: string): Promise<T | null>;
  putJson(key: string, value: unknown): Promise<void>;
  putObject(key: string, body: Buffer, options?: PutObjectOptions): Promise<void>;
  exists(key: string): Promise<boolean>;
  deleteMany(keys: string[]): Promise<number>;
}

export interface BackupOptions {
  prefix: string;
  fireflyUrl: string;
  pageSize: number;
  dryRun: boolean;
  pruneDeleted: boolean;
  lookupTransactions: boolean;
  now?: Date;
}

export interface BackupSummary {
  uploaded: number;
  skipped: number;
  failed: number;
  pruned: number;
  dryRun: boolean;
}

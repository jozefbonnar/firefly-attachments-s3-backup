import { log } from "./log";
import { parseAttachmentPage, parseTransaction } from "./parse";
import { HttpError, isRetryableStatus, withRetry } from "./retry";
import type { AttachmentPage, FireflyApi, TransactionInfo } from "./types";

export interface FireflyClientConfig {
  baseUrl: string;
  token: string;
  timeoutMs: number;
  maxRetries: number;
  retryBaseMs: number;
  debug: boolean;
}

export class FireflyClient implements FireflyApi {
  constructor(private readonly cfg: FireflyClientConfig) {}

  async listPage(page: number, limit: number): Promise<AttachmentPage> {
    const url = `${this.cfg.baseUrl}/api/v1/attachments?page=${page}&limit=${limit}`;
    const payload = await this.requestJson(url, "application/json");
    return parseAttachmentPage(payload);
  }

  async download(id: string): Promise<{ body: Buffer; contentType?: string }> {
    const url = `${this.cfg.baseUrl}/api/v1/attachments/${encodeURIComponent(id)}/download`;
    const response = await this.request(url, "*/*");
    const body = Buffer.from(await response.arrayBuffer());
    return { body, contentType: response.headers.get("content-type") ?? undefined };
  }

  async lookupJournal(journalId: string): Promise<TransactionInfo | null> {
    const url = `${this.cfg.baseUrl}/api/v1/transaction-journals/${encodeURIComponent(journalId)}`;
    try {
      const payload = await this.requestJson(url, "application/json");
      return parseTransaction(payload, journalId);
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) {
        log.warn(`Transaction journal ${journalId} was not found; continuing without it.`);
        return null;
      }
      throw error;
    }
  }

  private async requestJson(url: string, accept: string): Promise<unknown> {
    const response = await this.request(url, accept);
    return response.json();
  }

  private async request(url: string, accept: string): Promise<Response> {
    return withRetry(
      async () => {
        log.debug(this.cfg.debug, `GET ${url}`);
        let response: Response;
        try {
          response = await fetch(url, {
            method: "GET",
            headers: {
              Authorization: `Bearer ${this.cfg.token}`,
              Accept: accept,
            },
            signal: AbortSignal.timeout(this.cfg.timeoutMs),
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          throw new HttpError(`Firefly request failed: ${message}`, 0, true);
        }

        if (!response.ok) {
          const retryable = isRetryableStatus(response.status);
          throw new HttpError(
            `Firefly ${response.status} ${response.statusText} for ${url.replace(this.cfg.baseUrl, "")}`,
            response.status,
            retryable,
          );
        }
        return response;
      },
      {
        retries: this.cfg.maxRetries,
        baseMs: this.cfg.retryBaseMs,
        label: url,
        onRetry: (attempt, delayMs, error) => {
          const message = error instanceof Error ? error.message : String(error);
          log.warn(`Retry ${attempt}/${this.cfg.maxRetries} in ${delayMs}ms: ${message}`);
        },
      },
    );
  }
}

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export const isRetryableStatus = (status: number): boolean =>
  status === 408 || status === 429 || status >= 500;

export const isRetryableError = (error: unknown): boolean => {
  if (error instanceof HttpError) return error.retryable;
  if (!error || typeof error !== "object") return false;
  const err = error as { name?: string; code?: string; cause?: unknown };
  if (err.name === "AbortError" || err.name === "TimeoutError") return true;
  if (err.code && ["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT"].includes(err.code)) {
    return true;
  }
  if (err.cause) return isRetryableError(err.cause);
  return false;
};

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export interface RetryOptions {
  retries: number;
  baseMs: number;
  maxMs?: number;
  label: string;
  onRetry?: (attempt: number, delayMs: number, error: unknown) => void;
}

export async function withRetry<T>(fn: () => Promise<T>, options: RetryOptions): Promise<T> {
  const maxMs = options.maxMs ?? 30_000;
  let attempt = 0;

  for (;;) {
    try {
      return await fn();
    } catch (error) {
      attempt += 1;
      if (attempt > options.retries || !isRetryableError(error)) {
        throw error;
      }
      const delayMs = Math.min(maxMs, options.baseMs * 2 ** (attempt - 1));
      options.onRetry?.(attempt, delayMs, error);
      await sleep(delayMs);
    }
  }
}

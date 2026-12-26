import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import type { ObjectStore, PutObjectOptions } from "./types";

export interface BucketConfig {
  bucket: string;
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
}

const DELETE_BATCH = 1000;

const isNotFound = (error: unknown): boolean => {
  if (!error || typeof error !== "object") return false;
  const err = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return err.name === "NotFound" || err.name === "NoSuchKey" || err.$metadata?.httpStatusCode === 404;
};

/**
 * Thin S3 wrapper. Works with AWS S3, Cloudflare R2, Backblaze B2, and other
 * S3-compatible stores. Checksums are requested only when the API requires them,
 * because many compatible stores reject the SDK default CRC32 trailers.
 */
export class Bucket implements ObjectStore {
  private readonly client: S3Client;

  constructor(private readonly cfg: BucketConfig) {
    this.client = new S3Client({
      region: cfg.region || "us-east-1",
      endpoint: cfg.endpoint || undefined,
      forcePathStyle: cfg.forcePathStyle,
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
      },
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
      maxAttempts: 5,
    });
  }

  async getJson<T>(key: string): Promise<T | null> {
    try {
      const res = await this.client.send(new GetObjectCommand({ Bucket: this.cfg.bucket, Key: key }));
      const text = await res.Body?.transformToString();
      if (!text) return null;
      return JSON.parse(text) as T;
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async putJson(key: string, value: unknown): Promise<void> {
    const body = Buffer.from(`${JSON.stringify(value, null, 2)}\n`, "utf8");
    await this.putObject(key, body, { contentType: "application/json" });
  }

  async putObject(key: string, body: Buffer, options: PutObjectOptions = {}): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.cfg.bucket,
        Key: key,
        Body: body,
        ContentType: options.contentType,
        Metadata: options.metadata,
      }),
    );
  }

  async exists(key: string): Promise<boolean> {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.cfg.bucket, Key: key }));
      return true;
    } catch (error) {
      if (isNotFound(error)) return false;
      throw error;
    }
  }

  async deleteMany(keys: string[]): Promise<number> {
    let deleted = 0;
    for (let i = 0; i < keys.length; i += DELETE_BATCH) {
      const batch = keys.slice(i, i + DELETE_BATCH);
      const res = await this.client.send(
        new DeleteObjectsCommand({
          Bucket: this.cfg.bucket,
          Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true },
        }),
      );
      if (res.Errors && res.Errors.length > 0) {
        const first = res.Errors[0];
        throw new Error(
          `Failed to delete ${res.Errors.length} object(s); first: ${first.Key} ${first.Code} ${first.Message}`,
        );
      }
      deleted += batch.length;
    }
    return deleted;
  }

  destroy(): void {
    this.client.destroy();
  }
}

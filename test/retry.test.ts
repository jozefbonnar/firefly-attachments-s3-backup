import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadEnv } from "../src/env";
import { redact } from "../src/log";
import { HttpError, isRetryableError, withRetry } from "../src/retry";

describe("retry", () => {
  it("retries 5xx and timeouts, then succeeds", async () => {
    let calls = 0;
    const result = await withRetry(
      async () => {
        calls += 1;
        if (calls < 3) throw new HttpError("unavailable", 503, true);
        return "ok";
      },
      { retries: 4, baseMs: 1, label: "test" },
    );
    assert.equal(result, "ok");
    assert.equal(calls, 3);
  });

  it("does not retry a 401", async () => {
    let calls = 0;
    await assert.rejects(
      () =>
        withRetry(
          async () => {
            calls += 1;
            throw new HttpError("nope", 401, false);
          },
          { retries: 4, baseMs: 1, label: "test" },
        ),
      /nope/,
    );
    assert.equal(calls, 1);
  });

  it("treats abort and network errors as retryable", () => {
    const abort = new Error("aborted");
    abort.name = "AbortError";
    assert.equal(isRetryableError(abort), true);
    assert.equal(isRetryableError(Object.assign(new Error("reset"), { code: "ECONNRESET" })), true);
    assert.equal(isRetryableError(new HttpError("missing", 404, false)), false);
  });
});

describe("secrets", () => {
  it("redacts tokens and S3 secrets from log lines", () => {
    const env = {
      FIREFLY_PAT: "super-secret-token",
      S3_SECRET_ACCESS_KEY: "s3-secret-value",
      S3_ACCESS_KEY_ID: "AKIAEXAMPLE",
    };
    const line = "Authorization Bearer super-secret-token key=s3-secret-value id=AKIAEXAMPLE";
    const cleaned = redact(line, env);
    assert.equal(cleaned.includes("super-secret-token"), false);
    assert.equal(cleaned.includes("s3-secret-value"), false);
    assert.equal(cleaned.includes("AKIAEXAMPLE"), false);
  });
});

describe("loadEnv", () => {
  const base = {
    FIREFLY_URL: "https://firefly.example/",
    FIREFLY_PAT: "token",
    S3_BUCKET: "bucket",
    S3_ACCESS_KEY_ID: "id",
    S3_SECRET_ACCESS_KEY: "secret",
  };

  it("normalises the Firefly URL and honours --dry-run", () => {
    const env = loadEnv(base, ["node", "index.js", "--dry-run"]);
    assert.equal(env.FIREFLY_URL, "https://firefly.example");
    assert.equal(env.DRY_RUN, true);
    assert.equal(env.S3_FORCE_PATH_STYLE, false);
    assert.equal(env.S3_PREFIX, "firefly-attachments");
  });

  it("keeps virtual-hosted style when a custom endpoint is set and the override is unset", () => {
    const env = loadEnv({ ...base, S3_ENDPOINT: "https://t3.storageapi.dev" }, ["node"]);
    assert.equal(env.S3_FORCE_PATH_STYLE, false);
  });

  it("honours S3_FORCE_PATH_STYLE=true as an override", () => {
    const env = loadEnv(
      { ...base, S3_ENDPOINT: "https://minio.example:9000", S3_FORCE_PATH_STYLE: "true" },
      ["node"],
    );
    assert.equal(env.S3_FORCE_PATH_STYLE, true);
  });

  it("defaults S3_PREFIX to firefly-attachments when unset", () => {
    const env = loadEnv(base, ["node"]);
    assert.equal(env.S3_PREFIX, "firefly-attachments");
  });

  it("treats an explicitly empty S3_PREFIX as the bucket root", () => {
    const env = loadEnv({ ...base, S3_PREFIX: "" }, ["node"]);
    assert.equal(env.S3_PREFIX, "");
  });
});

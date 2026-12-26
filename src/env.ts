export interface Env {
  FIREFLY_URL: string;
  FIREFLY_PAT: string;
  S3_ENDPOINT: string;
  S3_REGION: string;
  S3_BUCKET: string;
  S3_ACCESS_KEY_ID: string;
  S3_SECRET_ACCESS_KEY: string;
  S3_PREFIX: string;
  S3_FORCE_PATH_STYLE: boolean;
  PRUNE_DELETED: boolean;
  DRY_RUN: boolean;
  LOOKUP_TRANSACTIONS: boolean;
  FIREFLY_PAGE_SIZE: number;
  HTTP_TIMEOUT_MS: number;
  HTTP_MAX_RETRIES: number;
  HTTP_RETRY_BASE_MS: number;
  DEBUG: boolean;
}

const truthy = (value: string | undefined): boolean => {
  if (value == null) return false;
  return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
};

const falsy = (value: string | undefined): boolean => {
  if (value == null || value.trim() === "") return false;
  return ["0", "false", "no", "off"].includes(value.trim().toLowerCase());
};

const required = (env: NodeJS.ProcessEnv, name: string): string => {
  const value = env[name]?.trim() ?? "";
  if (!value) {
    throw new Error(`Missing required environment variable ${name}.`);
  }
  return value;
};

const optional = (env: NodeJS.ProcessEnv, name: string, fallback = ""): string => {
  const value = env[name];
  return value == null ? fallback : value.trim();
};

const integer = (env: NodeJS.ProcessEnv, name: string, fallback: number, min: number): number => {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < min) {
    throw new Error(`${name} must be an integer >= ${min}.`);
  }
  return parsed;
};

const normalizeUrl = (value: string): string => value.trim().replace(/\/+$/, "");

const normalizePrefix = (value: string): string => value.trim().replace(/^\/+|\/+$/g, "");

const forcePathStyle = (env: NodeJS.ProcessEnv, endpoint: string): boolean => {
  const raw = env.S3_FORCE_PATH_STYLE;
  if (truthy(raw)) return true;
  if (falsy(raw)) return false;
  // Custom endpoints (R2, B2, MinIO) are more reliable with path-style URLs.
  return endpoint.length > 0;
};

export const loadEnv = (env: NodeJS.ProcessEnv = process.env, argv: string[] = process.argv): Env => {
  const endpoint = optional(env, "S3_ENDPOINT");
  const dryRunFlag = argv.includes("--dry-run");

  return {
    FIREFLY_URL: normalizeUrl(required(env, "FIREFLY_URL")),
    FIREFLY_PAT: required(env, "FIREFLY_PAT"),
    S3_ENDPOINT: endpoint ? normalizeUrl(endpoint.startsWith("http") ? endpoint : `https://${endpoint}`) : "",
    S3_REGION: optional(env, "S3_REGION", "us-east-1") || "us-east-1",
    S3_BUCKET: required(env, "S3_BUCKET"),
    S3_ACCESS_KEY_ID: required(env, "S3_ACCESS_KEY_ID"),
    S3_SECRET_ACCESS_KEY: required(env, "S3_SECRET_ACCESS_KEY"),
    S3_PREFIX: normalizePrefix(optional(env, "S3_PREFIX")),
    S3_FORCE_PATH_STYLE: forcePathStyle(env, endpoint),
    PRUNE_DELETED: truthy(env.PRUNE_DELETED),
    DRY_RUN: dryRunFlag || truthy(env.DRY_RUN),
    LOOKUP_TRANSACTIONS: env.LOOKUP_TRANSACTIONS == null || env.LOOKUP_TRANSACTIONS.trim() === ""
      ? true
      : !falsy(env.LOOKUP_TRANSACTIONS),
    FIREFLY_PAGE_SIZE: integer(env, "FIREFLY_PAGE_SIZE", 50, 1),
    HTTP_TIMEOUT_MS: integer(env, "HTTP_TIMEOUT_MS", 60_000, 1),
    HTTP_MAX_RETRIES: integer(env, "HTTP_MAX_RETRIES", 6, 0),
    HTTP_RETRY_BASE_MS: integer(env, "HTTP_RETRY_BASE_MS", 1000, 1),
    DEBUG: truthy(env.DEBUG),
  };
};

const SECRET_ENV_KEYS = ["FIREFLY_PAT", "S3_SECRET_ACCESS_KEY", "S3_ACCESS_KEY_ID"] as const;

/** Replace known secret values so they never appear in logs. */
export const redact = (value: string, env: NodeJS.ProcessEnv = process.env): string => {
  let out = value;
  for (const key of SECRET_ENV_KEYS) {
    const secret = env[key];
    if (secret && secret.length >= 4) {
      out = out.split(secret).join("[redacted]");
    }
  }
  out = out.replace(/(Bearer\s+)[^\s]+/gi, "$1[redacted]");
  return out;
};

export const log = {
  info(message: string): void {
    console.log(redact(message));
  },
  warn(message: string): void {
    console.warn(redact(message));
  },
  error(message: string): void {
    console.error(redact(message));
  },
  debug(enabled: boolean, message: string): void {
    if (enabled) console.log(redact(`[debug] ${message}`));
  },
};

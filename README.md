# Firefly III attachments → S3 backup

Scheduled job that copies Firefly III attachments (receipts, PDFs, images) into any S3-compatible bucket. It runs as a Railway cron service: one backup pass, then the process exits `0` on success and non-zero on failure.

Inspired by [davidahill/railway-mysql-backup](https://github.com/davidahill/railway-mysql-backup).

## Deploy on Railway

<!--
  After this repository is published as a Railway template, replace
  REPLACE_WITH_TEMPLATE_CODE in the URL below with the template code
  (or slug) from the template's share page.
-->
[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/REPLACE_WITH_TEMPLATE_CODE)

The template creates this cron service and a Railway Bucket, then wires the bucket credentials in as reference variables. You supply the Firefly III URL and a personal access token.

## What it does

On each run the job:

1. Lists every attachment through the Firefly III REST API (`GET /api/v1/attachments`, paginated).
2. Skips files that are already in the bucket and unchanged (Firefly `md5`/`hash` and size, plus the object still being present).
3. Downloads new or changed files with `GET /api/v1/attachments/{id}/download`.
4. Uploads them under `{prefix}/{YYYY}/{MM}/{attachment_id}-{sanitised filename}`.
5. Writes `index.json` with each attachment's metadata and, when the file belongs to a transaction, the journal date and description.
6. Leaves objects in the bucket when an attachment disappears from Firefly, unless `PRUNE_DELETED=true`.

A single attachment failure is logged and the rest of the run continues. The exit code is still non-zero if anything failed. Tokens and S3 secrets are never written to the logs.

## Why this uses the API instead of the volume

Firefly III on Railway keeps uploads on a volume that is mounted only on the Firefly service. Railway volumes cannot be shared between services, so a second cron container cannot read that disk.

The backup therefore talks only to Firefly's HTTP API. The download endpoint returns the original file bytes. Older Firefly III releases encrypted attachments on disk with `APP_KEY`; the API is the supported way to obtain a usable copy either way. This job never mounts or reads the upload volume.

## Railway template setup

Recommended composition:

- This service, built from the repository `Dockerfile`.
- A Railway Bucket for the attachment copies.

Set these variables on the backup service. Replace `<bucket>` with the bucket's name in the template, and `<firefly-service>` with the Firefly III service name when Firefly runs in the same project.

| Variable | Value |
| --- | --- |
| `S3_BUCKET` | `${{<bucket>.BUCKET}}` |
| `S3_ACCESS_KEY_ID` | `${{<bucket>.ACCESS_KEY_ID}}` |
| `S3_SECRET_ACCESS_KEY` | `${{<bucket>.SECRET_ACCESS_KEY}}` |
| `S3_ENDPOINT` | `${{<bucket>.ENDPOINT}}` |
| `S3_REGION` | `${{<bucket>.REGION}}` |
| `FIREFLY_URL` | User-supplied. Same-project example: `http://${{<firefly-service>.RAILWAY_PRIVATE_DOMAIN}}:8080` |
| `FIREFLY_PAT` | Required user-supplied secret |

Leave `S3_PREFIX` and `S3_FORCE_PATH_STYLE` unset on a template deploy. The job then stores files under `firefly-attachments/` and uses virtual-hosted style, which Railway buckets need.

`FIREFLY_URL` is the Firefly III base URL with no API path. When Firefly is in another project or outside Railway, enter its public HTTPS URL.

Create `FIREFLY_PAT` in Firefly III under **Options → Profile → OAuth → Personal Access Tokens**. Mark it as a required secret on the template so each deploy asks for it.

Cron schedule: `0 3 * * *` (daily at 03:00 UTC). Restart policy: **Never**. The process must exit when the run finishes, otherwise Railway skips the next cron tick.

`railway.json` sets those cron and restart defaults. Confirm both values on the service after deploy; new Railway services are also configured from the dashboard.

Optional advanced overrides:

- `S3_PREFIX`: folder inside the bucket. Default `firefly-attachments`. An explicitly empty value stores objects at the bucket root.
- `S3_FORCE_PATH_STYLE`: default `false` (virtual-hosted). Set `true` for MinIO or another endpoint that needs path-style URLs.

## Manual Railway deploy

1. In the Railway project that already runs Firefly III, create a **new service** from this GitHub repository.
2. Railway will build the included `Dockerfile`.
3. Add a Railway Bucket, or use your own S3-compatible storage (see below).
4. Open the new service → **Variables** and set the values in the table above, or the bring-your-own-storage examples.
5. Open **Settings** → **Cron Schedule** and set `0 3 * * *` (daily at 03:00 UTC) or another expression. Confirm the schedule is saved on the service.
6. Leave the restart policy at **Never**.
7. Trigger a first run from the service (or wait for the schedule) and check the logs for a `Summary:` line.

### Environment variables

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `FIREFLY_URL` | yes | | Firefly III base URL, no path. Private Railway URL is preferred when both services share a project. |
| `FIREFLY_PAT` | yes | | Personal access token. Sent as `Authorization: Bearer …`. |
| `S3_BUCKET` | yes | | Destination bucket name. |
| `S3_ACCESS_KEY_ID` | yes | | Access key for the bucket. |
| `S3_SECRET_ACCESS_KEY` | yes | | Secret key for the bucket. |
| `S3_REGION` | no | `us-east-1` | Signing region. Use `auto` for Cloudflare R2. Railway buckets report their own region. |
| `S3_ENDPOINT` | no | empty | Custom S3 endpoint. Leave empty for AWS S3. |
| `S3_PREFIX` | no | `firefly-attachments` | Folder inside the bucket. Unset uses the default. An explicitly empty value stores objects at the bucket root. |
| `S3_FORCE_PATH_STYLE` | no | `false` | Virtual-hosted style by default, including when `S3_ENDPOINT` is set. Set `true` for MinIO or other path-style endpoints. |
| `PRUNE_DELETED` | no | `false` | When `true`, delete bucket objects whose attachments no longer exist in Firefly. |
| `DRY_RUN` | no | `false` | Plan the run without downloading, uploading, writing `index.json`, or pruning. `--dry-run` does the same. |
| `LOOKUP_TRANSACTIONS` | no | `true` | Fetch date and description for `TransactionJournal` attachments. Lookups are cached per journal. |
| `FIREFLY_PAGE_SIZE` | no | `50` | Attachments requested per API page. |
| `HTTP_TIMEOUT_MS` | no | `60000` | Per-request timeout. Cold Firefly hosts are retried. |
| `HTTP_MAX_RETRIES` | no | `6` | Retries for timeouts, network errors, HTTP 408/429, and 5xx. |
| `HTTP_RETRY_BASE_MS` | no | `1000` | First retry delay; later delays double, capped at 30s. |
| `DEBUG` | no | `false` | Extra request logs. Secrets stay redacted. |

Copy [`.env.example`](.env.example) for local runs. Never commit a filled-in `.env`.

### Cloudflare R2

```bash
S3_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com
S3_REGION=auto
S3_BUCKET=<bucket-name>
S3_ACCESS_KEY_ID=<R2 access key id>
S3_SECRET_ACCESS_KEY=<R2 secret access key>
```

Create an R2 API token with Object Read & Write on that bucket. Region must be `auto`. Virtual-hosted style is the default; set `S3_FORCE_PATH_STYLE=true` only if a client or network path requires it. `S3_PREFIX` defaults to `firefly-attachments`.

### Backblaze B2

```bash
S3_ENDPOINT=https://s3.<region>.backblazeb2.com
S3_REGION=<region>
S3_BUCKET=<bucket-name>
S3_ACCESS_KEY_ID=<B2 application key id>
S3_SECRET_ACCESS_KEY=<B2 application key>
```

Use an application key, not the master key. The region is the second label of the bucket endpoint, for example `us-west-004`. Virtual-hosted style is the default and works for bucket names without dots. Set `S3_FORCE_PATH_STYLE=true` if the bucket name contains a period. `S3_PREFIX` defaults to `firefly-attachments`.

### AWS S3

```bash
S3_ENDPOINT=
S3_REGION=eu-west-1
S3_BUCKET=<bucket-name>
S3_ACCESS_KEY_ID=<IAM access key id>
S3_SECRET_ACCESS_KEY=<IAM secret access key>
```

Leave `S3_ENDPOINT` empty so the AWS SDK uses the regional S3 endpoint. Virtual-hosted style and the `firefly-attachments` prefix are the defaults.

## Bucket layout

```
<bucket>/
  <prefix>/
    index.json
    2026/03/12-receipt.pdf
    2026/03/18-scan_front.jpg
```

`index.json` is enough to browse the backup without Firefly: filename, title, mime, size, md5, attachable type and id, timestamps, object key, and the linked transaction when lookup is enabled.

Each object also stores `firefly-id`, `firefly-md5`, `firefly-size`, and `firefly-updated-at` metadata.

## Restore

The files in S3 are the plain, decrypted originals returned by Firefly's download API. Download them with any S3 client:

```bash
aws s3 sync "s3://$S3_BUCKET/$S3_PREFIX" ./firefly-attachments \
  --endpoint-url "$S3_ENDPOINT"
```

Omit `--endpoint-url` for AWS S3. Open `index.json` to match a file back to its transaction date and description. To put a file back into Firefly, attach it again from the Firefly UI or API; this job does not restore into Firefly.

## Run locally

Node 22+.

```bash
npm ci
npm test
cp .env.example .env   # fill in values; do not commit .env
set -a && source .env && set +a
npm run build
node dist/src/index.js --dry-run
node dist/src/index.js
```

## Retries and exit codes

Firefly on Railway can be asleep or slow. Listing, download, and journal requests retry on timeouts, network errors, HTTP 408/429, and 5xx, with exponential backoff. HTTP 401/403/404 are not retried.

| Exit code | Meaning |
| --- | --- |
| `0` | Every attachment was uploaded or skipped. |
| `1` | Configuration error, listing failure, or at least one attachment failed. |
| `3` | Unexpected crash. |

## Licence

MIT. See [LICENSE](LICENSE). Copyright (c) 2026 Jozef Bonnar.

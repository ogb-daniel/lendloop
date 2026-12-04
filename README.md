# LendLoop

> **Borrow what you need. Lend what you don't.**

LendLoop is a security-minded neighborhood tool-lending board built with **Next.js (App Router)**, **Clerk**, **Convex**, **TypeScript**, and **n8n**. Neighbors can browse available tools publicly without exposing owner details, sign in to list and borrow tools, approve or decline requests on their own listings, track automated notifications and overdue reminders per loan, and administer community trust badges with server-enforced RBAC.

---

## Features Implemented

### Public Page (`/`)
- Displays **LendLoop** branding, tagline, and a **"Sign in to lend or borrow"** CTA wired to Clerk.
- Pulls a live, read-only catalog of currently available tools from Convex (`api.tools.listPublicAvailable`) returning **only `name` and `category`** — zero owner IDs, names, descriptions, or PII leave the database layer.

### Authenticated Lending Board (`/board`)
- **All Tools**: Browse every active neighborhood listing with availability status (`Available` / `On loan`), category filter pills, search, lender first name + **Trusted Lender** badge, and a date-range borrow request flow.
- **My Listings**: Create, edit, and remove your own tool listings (`name`, `category`, `condition`, `description`).
- **My Requests**: Track submitted borrow requests, cancel pending requests, see overdue status, and view recent n8n automation activity on each loan.
- **Incoming Requests**: Approve or decline pending requests on your own tools (with atomic overlap detection) and mark approved loans as returned.
- **Admin View** (server-gated to `role === "admin"`):
  - View all neighborhood loans and their automation timelines.
  - Remove any listing (with mandatory audit log entry and automatic cancellation of pending requests).
  - Mark or unmark any neighbor as a **Trusted Lender** (audit-logged).
  - Inspect the **n8n Automation & Error Log** so failed webhooks or workflow executions never go unseen.
- **(Bonus) Per-Loan Automation Activity**: Each loan card shows recent automated workflow activity (e.g., *"Request notification delivered · 2m ago"*, *"Overdue reminder sent · 2 days ago"*).

### Automated Workflows (`n8n/workflows/`)
1. **[01-request-notification.json](n8n/workflows/01-request-notification.json)** — Triggered via HMAC-signed webhook whenever a borrow request is created, approved, declined, or marked returned. Verifies raw-body HMAC-SHA256 + replay window (±5 min), dispatches a PII-minimized notification (external webhook or structured mock log), and writes an idempotent delivery acknowledgement back to Convex.
2. **[02-overdue-reminders.json](n8n/workflows/02-overdue-reminders.json)** — Runs daily at 09:00 UTC (plus manual trigger for testing). Signs a `GET /api/n8n/overdue-loans` request to Convex, sends a reminder for each overdue loan not yet reminded today, and writes status back idempotently to `POST /api/n8n/reminder-status`.
3. **[03-error-handler.json](n8n/workflows/03-error-handler.json)** — Dedicated `errorTrigger` workflow wired to both primary workflows. Redacts accidental secrets/emails from error traces and posts failures back to Convex `POST /api/n8n/workflow-error` (and optional ops alert webhook) so failures surface immediately in the Admin dashboard.

---

## Architecture

```mermaid
flowchart LR
  Browser["Next.js App Router\n(Public / & Protected /board)"]
  Clerk["Clerk Auth\n(HttpOnly Sessions + JWT Role Claims)"]
  ConvexDB["Convex Functions & DB\n(RBAC, Rate Limits, Audit Logs, Outbox)"]
  ConvexHTTP["Convex HTTP Actions\n(/api/n8n/* HMAC-Verified)"]
  N8N["Self-Hosted n8n (Docker)\nWF1: Request Notification\nWF2: Daily Overdue Reminders\nWF3: Error Handler"]
  Notify["Notification Channel\n(Webhook / Slack / Mock Log)"]

  Browser <-->|OIDC / Session Cookies| Clerk
  Browser <-->|Verified Clerk JWT| ConvexDB
  ConvexDB -->|Transactional Outbox\nHMAC-SHA256 + Retries| N8N
  N8N -->|Signed GET/POST\nIdempotent Write-Back| ConvexHTTP
  ConvexHTTP <--> ConvexDB
  N8N --> Notify
```

### Repository Structure

```text
lendloop/
├── convex/
│   ├── auth.config.ts           # Clerk JWT issuer verification
│   ├── schema.ts                # Tables: users, tools, loans, automationEvents, auditLogs, rateLimits
│   ├── users.ts                 # User sync, Trusted Lender toggle (admin), CLI role helper
│   ├── tools.ts                 # Public minimal catalog, authenticated catalog, owner/admin CRUD
│   ├── loans.ts                 # Borrow lifecycle, overlap checks, outbox scheduling, admin view
│   ├── n8n.ts                   # Outbound signed dispatcher with retries + idempotent write-backs
│   ├── http.ts                  # HMAC-verified HTTP routes (/api/n8n/*) + /api/health
│   ├── seed.ts                  # CLI-only internalMutation for realistic local demo data
│   └── lib/
│       ├── auth.ts              # Fail-closed requireIdentity / requireAdmin / ownership guards
│       ├── hmac.ts              # Web Crypto HMAC-SHA256 signing & constant-time verification
│       ├── rateLimit.ts         # Fixed-window DB-backed rate limiter
│       ├── validation.ts        # Strict allow-lists, date validation, PII masking, error redaction
│       └── constants.ts         # Shared enums & limits
├── n8n/
│   ├── workflows/
│   │   ├── 01-request-notification.json
│   │   ├── 02-overdue-reminders.json
│   │   └── 03-error-handler.json
│   ├── .env.example             # Template for Docker Compose n8n (copied to .env)
│   └── import-workflows.sh      # One-command workflow import into local Docker n8n
├── src/
│   ├── proxy.ts                 # Clerk route protection + CSP & security headers (Next.js 16)
│   ├── app/                     # App Router pages (/, /board, /sign-in, /sign-up)
│   ├── components/              # Public catalog, Lending Board, Admin panel, accessible modals
│   └── lib/                     # Env checks and formatting utilities
├── tests/
│   ├── convex-backend.test.ts   # End-to-end Convex RBAC, data minimization, HMAC & retry tests
│   └── hmac-and-workflows.test.ts  # Crypto unit tests + static security audit of exported n8n JSONs
├── docker-compose.yml           # Self-hosted n8n bound strictly to 127.0.0.1:5678
├── .env.example                 # Template for Next.js + Clerk + Convex (copied to .env.local)
└── next.config.ts               # Security headers & Cache-Control: no-store on /board
```

---

## Local Setup

### Prerequisites
- Node.js 20.19+ (Node 22+ recommended for Convex CLI)
- Docker & Docker Compose (for self-hosted n8n)
- Free [Clerk](https://clerk.com) account and [Convex](https://convex.dev) account

### 1. Install Dependencies & Run Tests (Works Without External Accounts)

```bash
npm install
npm test
npm run typecheck
npm run lint
```

### 2. Configure Clerk Authentication & Role Claims

1. Create a Clerk application and copy your Publishable Key and Secret Key.
2. Enable the **Convex JWT template** in Clerk Dashboard (**JWT Templates → New template → Convex**).
3. Add `publicMetadata` to the JWT template claims so Convex receives verified admin roles without extra network round-trips:
   ```json
   {
     "metadata": "{{user.public_metadata}}"
   }
   ```
4. Copy your Clerk Issuer URL (e.g., `https://<instance>.clerk.accounts.dev`).
5. To make any user an **admin**, open **Clerk Dashboard → Users → [User] → Public metadata** and set:
   ```json
   { "role": "admin" }
   ```
   *(Alternatively, for local testing without custom claims, promote a signed-in user via Convex CLI: `npx convex run users:setRoleByClerkId '{"clerkUserId":"user_...","role":"admin"}'` — this is an `internalMutation` and cannot be invoked from the browser.)*

### 3. Configure Environment Variables

Copy the two separate templates so Next.js and Docker Compose stay isolated:

```bash
cp .env.example .env.local      # Next.js + Clerk + Convex ONLY
cp n8n/.env.example .env        # Docker Compose n8n ONLY
```

> **Important:** Do **not** put Docker's `CONVEX_SITE_URL` inside `.env.local`. Convex CLI looks for a single `*CONVEX_SITE_URL` key when auto-updating `.env.local` — having both `NEXT_PUBLIC_CONVEX_SITE_URL` and `CONVEX_SITE_URL` in `.env.local` causes `npx convex dev` to skip updating `.env.local`.

Generate two strong 32-byte secrets:

```bash
openssl rand -hex 32   # Shared HMAC secret (use for BOTH Convex N8N_WEBHOOK_SIGNING_SECRET and .env LENDLOOP_WEBHOOK_SECRET)
openssl rand -hex 32   # n8n encryption key (use for .env N8N_ENCRYPTION_KEY)
```

Fill in:
- **`.env.local`**: Set `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`. Leave `NEXT_PUBLIC_CONVEX_URL` / `NEXT_PUBLIC_CONVEX_SITE_URL` for `npx convex dev` to populate automatically in Step 4.
- **`.env`** (for Docker n8n):
  - Set `N8N_ENCRYPTION_KEY` and `LENDLOOP_WEBHOOK_SECRET`.
  - Set `CONVEX_SITE_URL` **before** starting Docker (do not leave the placeholder `https://your-deployment.convex.site`):
    - **Local Convex (`npx convex dev` without cloud login):** `CONVEX_SITE_URL=http://host.docker.internal:3211`
    - **Convex Cloud (`npx convex login`):** `CONVEX_SITE_URL=https://<your-deployment>.convex.site`

### 4. Start Convex & Set Backend Secrets

In **Terminal 1**, start Convex:

```bash
npx convex dev
```

*(Works either locally on ports `3210`/`3211` without a Convex account, or against Convex Cloud after `npx convex login`. Verify that `.env.local` now contains your real `NEXT_PUBLIC_CONVEX_URL` and `NEXT_PUBLIC_CONVEX_SITE_URL`.)*

On first push, Convex will pause until `CLERK_JWT_ISSUER_DOMAIN` is set on the deployment. Keep `npx convex dev` running in Terminal 1, and in **Terminal 2** set all three Convex backend variables (Convex functions do **not** read `.env` or `.env.local`):

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN "https://<your-instance>.clerk.accounts.dev"
npx convex env set N8N_WEBHOOK_SIGNING_SECRET "<exact value of LENDLOOP_WEBHOOK_SECRET from .env>"
npx convex env set N8N_REQUEST_WEBHOOK_URL "http://127.0.0.1:5678/webhook/lendloop-request-event"
```

Verify with `npx convex env list` and confirm Terminal 1 prints **`Convex functions ready`**.

> **Local vs. Cloud Convex webhook URLs:**
> - **Local Convex (`http://127.0.0.1:3210`):** Convex runs on your machine, so `N8N_REQUEST_WEBHOOK_URL` points directly to `http://127.0.0.1:5678/webhook/lendloop-request-event` (note: `/webhook/...` production path, not `/webhook-test/...`).
> - **Convex Cloud (`*.convex.cloud`):** Convex executes actions in the cloud and cannot reach `127.0.0.1`, so expose port `5678` via a tunnel (e.g., `ngrok http 127.0.0.1:5678`) for `N8N_REQUEST_WEBHOOK_URL`.

*(Optional)* Seed 6 sample neighborhood tools plus 1 overdue loan (for testing Workflow 2):

```bash
npx convex run seed:seedNeighborhoodDemo
```

> **Note on seeded users:** `seedNeighborhoodDemo` inserts sample neighbor listings (`Maya Lin`, `Devon Patel`) into **Convex only** — it does **not** create login accounts in Clerk. To sign in during testing, click **Sign up** in Clerk with your own email, or use Clerk's dev test-email pattern (`you+lender+clerk_test@example.com` and `you+borrower+clerk_test@example.com` both accept verification code `424242` on Clerk dev instances).

### 5. Start Self-Hosted n8n & Import Workflows

Confirm `.env` has your real `N8N_ENCRYPTION_KEY`, `LENDLOOP_WEBHOOK_SECRET`, and `CONVEX_SITE_URL`, then start n8n:

```bash
docker compose up -d
```

1. Open `http://127.0.0.1:5678` and **complete the initial n8n owner setup first** (importing via CLI before owner setup can leave workflows unattached to your personal project).
2. Import all three workflows (runs as container user `node`), then **refresh** `http://127.0.0.1:5678`:
   ```bash
   ./n8n/import-workflows.sh
   ```
   *(Alternatively, import each JSON from `n8n/workflows/` directly in the n8n UI via **Create Workflow → `⋮` menu → Import from File...**.)*
3. Activate **only** the two primary workflows:
   - Toggle **Active**: `LendLoop - 01 Request Notification`
   - Toggle **Active**: `LendLoop - 02 Daily Overdue Reminders`
   - Leave **Inactive**: `LendLoop - 03 Centralized Error Handler` *(In n8n, workflows starting with an `Error Trigger` node cannot be toggled Active — n8n runs them automatically whenever an active workflow referencing them under **Settings → Error Workflow** fails.)*

> **If you edit `.env` later**, recreate the n8n container so it reloads the updated variables:
> ```bash
> docker compose up -d --force-recreate
> ```

### 6. Start Next.js

Start Next.js **after** Step 4 has populated `NEXT_PUBLIC_CONVEX_URL` in `.env.local` (if `npm run dev` was already running earlier, restart it so the client bundle picks up the updated `.env.local`):

```bash
npm run dev
```

Visit **`http://localhost:3000`** (use `localhost`, matching `next dev -H localhost` and Clerk's session cookie origin; requests to `127.0.0.1:3000` redirect to `localhost:3000` automatically in dev).

---

## End-to-End Verification Checklist

1. **Public page & data minimization (`/`)**: While signed out, verify available tools show **name and category only** (no owner names/emails/descriptions), and visiting `/board` redirects to `/sign-in`.
2. **CRUD & borrow lifecycle (`/board`)**: Sign up two Clerk users (e.g. `+lender+clerk_test` and `+borrower+clerk_test`), list a tool as User A, request to borrow as User B, approve as User A, confirm overlapping requests are rejected, and mark returned.
3. **n8n Workflow 1 (`01 Request Notification`)**: After creating/approving/returning a request, check **n8n → Executions** (green run, `Verify HMAC Signature` passed, mock notification logged, `Write Delivery Ack to Convex` returned `200`) and verify the **Automation activity** timeline on the loan card in LendLoop.
4. **n8n Workflow 2 (`02 Daily Overdue Reminders`) & idempotency**: Click **Test workflow** in n8n on Workflow 2 → confirms the seeded overdue *Electric Pressure Washer* receives a reminder and writes status back to Convex. Click **Test workflow** a second time on the same day → returns `0` due loans (and replaying identical `idempotencyKey` returns `duplicate: true` without incrementing `reminderCount`).
5. **RBAC & Admin**: Promote User A via Clerk `publicMetadata: { "role": "admin" }` or `npx convex run users:setRoleByClerkId '{"clerkUserId":"user_...","role":"admin"}'` → confirm the **Admin** tab unlocks all neighborhood loans, **Trusted Lender** badge toggling, removing any listing, and the n8n automation/error log.
6. **HMAC rejection (`401 Unauthorized`)**:
   ```bash
   # Forged signature rejected by n8n Workflow 1 (expect 401)
   curl -i -X POST http://127.0.0.1:5678/webhook/lendloop-request-event \
     -H "Content-Type: application/json" \
     -H "X-LendLoop-Timestamp: $(date +%s)" \
     -H "X-LendLoop-Signature: sha256=0000000000000000000000000000000000000000000000000000000000000000" \
     -d '{"eventType":"loan.requested"}'

   # Unsigned request rejected by Convex HTTP endpoint (expect 401)
   curl -i http://127.0.0.1:3211/api/n8n/overdue-loans
   ```
7. **Troubleshooting quick checks**:
   - *Public catalog stuck on loading shimmer:* confirm `npx convex dev` shows `Convex functions ready`, `.env.local` has the real `NEXT_PUBLIC_CONVEX_URL`, and restart `npm run dev`.
   - *No executions in n8n after borrow request:* inspect `npx convex data automationEvents` to see the exact HTTP status or configuration error, confirm `N8N_REQUEST_WEBHOOK_URL` is set in `npx convex env list`, and verify Workflow 1 is toggled **Active**.
   - *Write-back returns 404 / "could not be found":* confirm `CONVEX_SITE_URL` in `.env` is your real Convex HTTP URL (not `your-deployment.convex.site`) and run `docker compose up -d --force-recreate`.

---

## Environment Variables Reference

| Variable | Where Set | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local` | Clerk client initialization |
| `CLERK_SECRET_KEY` | `.env.local` | Clerk Next.js server middleware & session validation |
| `NEXT_PUBLIC_CONVEX_URL` | `.env.local` | Convex WebSocket/client URL |
| `NEXT_PUBLIC_CONVEX_SITE_URL` | `.env.local` | Convex HTTP Actions origin (used in CSP `connect-src`) |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex Env | Trusted Clerk OIDC issuer for JWT verification |
| `N8N_WEBHOOK_SIGNING_SECRET` | Convex Env | Shared secret (≥ 16 chars, recommended 32-byte hex) for bidirectional HMAC-SHA256 |
| `N8N_REQUEST_WEBHOOK_URL` | Convex Env | Target n8n Webhook URL for Workflow 1 (`POST /webhook/lendloop-request-event`) |
| `N8N_ENCRYPTION_KEY` | `.env` (Docker) | Encrypts n8n stored credentials at rest inside SQLite/Postgres |
| `CONVEX_SITE_URL` | `.env` (Docker) | Base URL for Convex HTTP Actions (`http://host.docker.internal:3211` for local Convex, or `https://<deployment>.convex.site` for Convex Cloud) |
| `LENDLOOP_WEBHOOK_SECRET` | `.env` (Docker) | Same shared HMAC secret configured on Convex |
| `NOTIFICATION_WEBHOOK_URL` | `.env` (Docker, optional) | Optional Slack/Discord/webhook receiver; if blank, n8n logs structured mock notifications |
| `ERROR_ALERT_WEBHOOK_URL` | `.env` (Docker, optional) | Optional ops alerting webhook for Workflow 3 |

---

## Security & Data-Minimization Decisions

### 1. Server-Enforced RBAC (Defense in Depth)
- Every protected Convex query and mutation starts with a centralized guard in [`convex/lib/auth.ts`](convex/lib/auth.ts) (`requireAuthenticatedUser`, `requireOrProvisionUser`, `requireAdminUser`, `assertOwnerOnly`, `assertOwnerOrAdmin`).
- **Fail closed**: missing/invalid JWTs throw `UNAUTHENTICATED`; missing role/ownership throws `FORBIDDEN`.
- **Zero client-trusted privilege fields**: `users.syncCurrentUser` never accepts `role` or `isTrustedLender` arguments. Role elevation comes solely from cryptographically verified Clerk JWT claims (`publicMetadata.role`) or a server-only `internalMutation`.
- **Principle of least privilege**: Admins can remove any listing (audit-logged), view all loans, and toggle Trusted Lender, but cannot edit another user's listing text or approve/decline loans on tools they do not own.

### 2. Strict Data Minimization & PII Hygiene
- **Public catalog (`tools.listPublicAvailable`)** projects strictly `{ _id, name, category }`. Owner IDs, names, emails, conditions, and descriptions are never serialized to unauthenticated clients.
- **Authenticated views** display lenders by first name only (`firstNameOnly`) and mask contact addresses (`m***@example.com`) rather than printing raw emails in DOM labels or logs.
- **n8n payloads** include only the fields required to render the message (`toolName`, `startDate`, `endDate`, `recipient.displayName`, `counterpartyFirstName`, `daysOverdue`). No raw emails, Clerk IDs, role flags, or tool descriptions leave Convex in webhook bodies.
- **Error redaction**: `sanitizeErrorMessage()` strips Bearer tokens, `sha256=` signatures, long hex strings, and email addresses before persisting diagnostics in `automationEvents`.

### 3. Bidirectional HMAC-SHA256, Replay Protection & Idempotency
- **POST signing**: `HMAC-SHA256(secret, "${unixTimestamp}.${rawBody}")` sent via `X-LendLoop-Timestamp` and `X-LendLoop-Signature: sha256=<hex>`.
- **GET signing**: `HMAC-SHA256(secret, "GET\n${pathname}\n${unixTimestamp}\n")` so even `GET /api/n8n/overdue-loans` requires cryptographic authentication.
- **Constant-time verification**: Convex uses Web Crypto `crypto.subtle.verify`; n8n uses `crypto.timingSafeEqual` over raw request bytes (`rawBody: true`).
- **Replay window**: Timestamps outside `±300 seconds` are rejected with HTTP `401`.
- **Idempotent write-backs**: `automationEvents` enforces deduplication via indexed `idempotencyKey` (e.g., `overdue:<loanId>:<YYYY-MM-DD>`, `loan.requested:<loanId>`, `n8n-error:<executionId>`). Retries return `200 { ok: true, duplicate: true }` without creating duplicate records or double-incrementing `reminderCount`.

### 4. Reliability & No Silent Failures
- **Transactional Outbox**: Mutations insert the `automationEvents` row and schedule `internal.n8n.dispatchRequestNotification` inside the same Convex transaction.
- **Outbound retries**: Convex retries transient failures (`5xx`, `429`, network timeout) up to 3 times with backoff (`5s → 30s → 120s`) and records final failures visibly on the loan and in the Admin Automation Log.
- **Inbound retries & Error Workflow**: Every n8n HTTP Request node uses `retryOnFail: true` (`maxTries: 3`). Unhandled workflow failures trigger `03-error-handler.json`, which signs and reports the sanitized error back to Convex so admins see failures in-app.

### 5. Web App Hardening
- **Security headers**: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` locking down unused sensors, strict `Content-Security-Policy` (`frame-ancestors 'none'`, `object-src 'none'`), and `Cache-Control: no-store` on `/board`.
- **Self-hosted typography**: `Geist` and `Geist Mono` are bundled locally via the `geist` npm package (`font-src 'self'`), avoiding runtime third-party font fetches.
- **Rate limiting**: Convex enforces sliding/fixed-window rate limits on tool creation, borrow requests, and every `/api/n8n/*` HTTP endpoint.
- **Loopback binding**: Local dev (`next dev -H localhost`) and Docker n8n (`127.0.0.1:5678:5678`) bind strictly to loopback.

---

## What I Would Change to Run This in Production

1. **Secrets Management & Zero-Downtime Secret Rotation**:
   - Move all secrets (`N8N_WEBHOOK_SIGNING_SECRET`, `N8N_ENCRYPTION_KEY`, Clerk keys, notification API tokens) into **AWS Secrets Manager** (or SSM Parameter Store with KMS CMKs) and store n8n secrets inside **n8n External Secrets / Encrypted Credentials** rather than container environment variables (`N8N_BLOCK_ENV_ACCESS_IN_NODE=true`).
   - Support **dual-key HMAC verification** (`N8N_WEBHOOK_SIGNING_SECRET` + `N8N_WEBHOOK_SIGNING_SECRET_PREVIOUS`) so signing secrets can be rotated every 90 days without dropping in-flight webhooks.
2. **Production n8n Deployment & Network Isolation**:
   - Run n8n on **AWS ECS/Fargate** in queue mode backed by **RDS PostgreSQL** (encrypted at rest, IAM auth / mTLS) and **ElastiCache Redis** for horizontal worker scaling and durable execution state.
   - Terminate TLS 1.3 at an ALB/CloudFront with WAF rules, enable `N8N_SECURE_COOKIE=true`, restrict the n8n UI/editor to private VPN/SSO access while exposing only `/webhook/*` publicly behind signature validation.
3. **Real Transactional Delivery & Contact Privacy**:
   - Replace the mock notification logger with **AWS SES** (with SPF/DKIM/DMARC, bounce/complaint suppression lists) or Postmark/Resend. Keep recipient email resolution server-side via a scoped lookup or encrypted token rather than passing raw PII through workflow execution history logs, and configure n8n execution data retention pruning (`EXECUTIONS_DATA_MAX_AGE`).
4. **Observability, Alerting & Auditability**:
   - Ship structured JSON logs and distributed trace IDs (`X-LendLoop-Idempotency-Key` as correlation ID) from Next.js, Convex log streams, and n8n to **Datadog** and **Sentry**; page on-call if webhook failure rate or overdue-reminder job lag crosses SLO thresholds.
   - Stream `auditLogs` and AWS infrastructure access logs (**CloudTrail**) to immutable S3 storage with Object Lock for tamper-evident compliance retention.
5. **Auth Lifecycle & CSP Hardening**:
   - Wire **Clerk Svix webhooks** (`user.updated`, `user.deleted`, `session.revoked`) into a verified Convex HTTP endpoint to promptly deactivate deleted accounts and clear personal data on erasure requests.
   - Enable Clerk's strict **per-request CSP nonce mode** in Next.js middleware to eliminate `'unsafe-inline'` from `script-src`, and add automated dependency/SAST gates (Dependabot, CodeQL/Semgrep, `npm audit`) in GitHub Actions CI alongside the existing `vitest` RBAC/HMAC test suite.
6. **Database & Domain Edge Cases**:
   - Add a Convex scheduled reconciliation cron to flag stuck `pending` outbox events older than 10 minutes, add pagination (`paginate()`) to all list queries for large neighborhoods, and add explicit timezone support per neighborhood so "overdue" dates align with local midnight rather than UTC.

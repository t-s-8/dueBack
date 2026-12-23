# Dueback

- **Live app:** https://due-back-ivory.vercel.app
- **Storefront demo (ShopKart):** https://dueback-shopkart.vercel.app

**Neutral refund resolution & evidence layer for marketplaces and large sellers.**

> **Non-custodial by design:** Dueback moves no money, holds no customer funds, and initiates no payments. It reconciles state across all five parties involved in an online refund—**Marketplace**, **Seller**, **Payment Gateway**, **Acquiring Bank**, and **Issuing Bank**—and verifies confirmed inward bank credits before closing a case.

---

## 1. The Problem

When a customer cancels or returns an order and the refund never arrives, money stalls across five disconnected ledgers where each party only sees its own slice:

- The **marketplace** marks a refund *"Paid"* as soon as it dispatches the instruction.
- The **seller** may post an internal or truncated reference instead of a valid 12–22 character NPCI UTR/RRN.
- The **payment gateway** and **acquiring bank** hold settlement batches or fail reconciliation without notifying the customer.
- The **issuing bank** has no visibility into the marketplace order ID, leaving shoppers to chase support manually with screenshots.

*(Grievance scale cited in the project brief: Department of Consumer Affairs / PIB data for 25 Apr 2025 – 31 Jul 2026 reported ₹105+ crore across 1,66,189 refund-related grievances via the National Consumer Helpline, with ₹74+ crore from e-commerce.)*

---

## 2. How Dueback Solves It

1. **Separates `Initiated`, `Processed`, and `Credited`** — never collapses *"refund sent"* into *"money received"*.
2. **Pinpoints the Exact Break & Holding Party** — deterministic rules in [`src/lib/dueback-engine.ts`](src/lib/dueback-engine.ts) classify where funds stopped, record rule metadata (ID, version, effective date, source), and route deadline-bound escalations to the responsible counterparty.
3. **Keeps AI Strictly in Extraction & Comparison** — [`src/server/ai/index.ts`](src/server/ai/index.ts) uses Google Gemini (`@google/genai`, `DEMO_AI_MODE=live`) or deterministic offline fixtures (`DEMO_AI_MODE=fixtures`) only to extract UTR/RRN/amount/direction from bank SMS text or compare return photos against synced product metadata. Only deterministic checks (valid 12–22 character UTR/RRN + exact `amountInr` + `credit` direction) resolve a case.
4. **Computes Holiday- & Calendar-Adjusted ETAs** — [`src/lib/resolution-calendar.ts`](src/lib/resolution-calendar.ts) classifies issue origin (`E-com Issue`, `Seller Issue`, `Payment Gateway Issue`, `Bank Issue`, `Manual Review`), lists automated steps performed on the customer's behalf, surfaces National Consumer Helpline (`1915`) escalation guidance, and skips Sundays, 2nd/4th Saturdays, and Indian bank/public holidays.
5. **Embeds Directly in Any Storefront** — merchants install [`packages/cli/index.js`](packages/cli/index.js) (`dueback init`), notify Dueback server-to-server on cancellation, and render `/embed?token=<jwt>` inside an iframe locked via `CSP frame-ancestors` (`ALLOWED_ORIGINS`). Shoppers can poll live status, submit bank SMS/statement text, and upload return photos (JPEG/PNG/WebP, up to 3 MB) directly inside the widget.
6. **Provides Real-Time Operations & Advisory Trust Scoring** — the password-gated [`/live`](src/app/live/page.tsx) console polls live backend cases, manages demo clock advances/resets, dispatches escalations, and computes recency-weighted customer/seller trust tiers (`TRUSTED`, `WATCH`, `REVIEW_REQUIRED`, `INSUFFICIENT_HISTORY`) that exclude payment-rail breaks from customer risk.

---

## 3. How the Project Works

### End-to-End Flow

```
1. Storefront cancels or returns an order
      └─▶ POST /api/dueback/cancel (Bearer DUEBACK_SECRET)
              └─▶ Calls Dueback /api/v1/refunds (or /api/v1/orders + /api/v1/cases)
                  and mints a 30-min HS256 widget JWT via /api/v1/sessions or /api/v1/widget-token

2. Case opens idempotently per (marketplaceId, orderId)
      └─▶ Pure engine (src/lib/dueback-engine.ts) evaluates evidence, assigns breakType,
          holdingParty, ruleMatch, and payment-method demo deadline

3. Shopper tracks inside /embed?token=<jwt> (iframe locked by CSP frame-ancestors)
      ├─▶ Polls GET /api/v1/embed/status every 3s for three-state progress & calendar ETA
      ├─▶ Submits bank SMS / statement text -> POST /api/v1/embed/confirm
      └─▶ Uploads return photo (<= 3 MB)  -> POST /api/v1/embed/cases/:id/evidence

4. Seller updates bank reference via /seller
      └─▶ Authenticated POST /api/v1/seller/refunds records actor: 'seller' event

5. Overdue refresh & operations actions via /live
      ├─▶ Every read checks marketplace virtual clock and idempotently marks overdue cases
      ├─▶ Agents escalate, confirm credit (valid 12–22 char UTR), request evidence, or adjust deadlines
      └─▶ Advisory trust scoring computes 90-day recency-weighted risk (60-day half-life)

6. Case resolves ONLY on verified inward credit
      └─▶ Valid 12–22 char UTR/RRN + exact amountInr + credit wording
          (return photo mismatches flag EVIDENCE_MISMATCH for human review)
```

### Three Separated States

| State | Meaning |
| :--- | :--- |
| **`Initiated`** | Order cancelled/returned on the marketplace and refund obligation opened. |
| **`Processed`** | Seller or gateway supplied a settlement reference or batch instruction. |
| **`Credited`** | Issuing bank evidence verified inward credit (valid UTR/RRN + matching INR amount + credit phrasing). |

### Four Deterministic Break Types

| Break Type | Rule ID | Condition & Holding Party |
| :--- | :--- | :--- |
| **`paid_not_credited`** | `RULE-PNC-04` | Marked paid, but UTR is missing/invalid or zero inward credit exists at issuing bank → **Acquiring Bank** / **Issuing Bank**. |
| **`no_reference`** | `RULE-NOREF-02` | Initiated past window without a valid 12–22 char UTR/RRN → **Seller**. |
| **`stuck_settlement`** | `RULE-STUCK-03` | Gateway holds refund past demo settlement window (`wallet` 1d, `upi` 2d, `netbanking` 5d, `card`/`cod` 7d) → **Payment Gateway**. |
| **`duplicate_debit`** | `RULE-DUP-01` | Customer charged twice with only one refund issued → **Acquiring Bank**. |

Healthy in-progress cases start with `breakType: 'none'` and `status: 'opened'`. Return photo comparisons with `sameProductLikelihood < 0.4` or `modelMatch: false` flag `EVIDENCE_MISMATCH` and route to human review without auto-approving or rejecting.

---

## 4. Architecture & Routes

```
Storefront (examples/shopkart :3001)
   ├── POST /api/dueback/cancel (Bearer DUEBACK_SECRET)
   └── <iframe src="<DUEBACK_URL>/embed?token=<30m HS256 JWT>">
            │
            ▼
Dueback Next.js 16 App (App Router, Turbopack, React 19, TypeScript)
   ├── UI Routes: /, /customer, /seller, /console, /live, /embed, /architecture
   ├── Pure Domain Logic: src/lib/dueback-engine.ts, src/lib/resolution-calendar.ts
   ├── Server Services: src/server/case-service.ts, auth.ts, clock.ts, refund-views.ts
   ├── AI Extraction: src/server/ai/index.ts (@google/genai or offline fixtures)
   ├── Trust Scoring: src/server/trust/index.ts (advisory on-read scoring)
   └── Persistence: src/server/repos/ (Supabase Postgres + RLS; dev-only memory fallback)
```

### UI Pages
| Route | Description |
| :--- | :--- |
| `/` | Product story, hero CLI/AI integration strip, 5-party alignment, 3-state & 4-break switcher, and interactive evidence workbench. |
| `/customer` | Client-store (`DuebackProvider`) shopper dossier with plain-language status, 5-party trail, and holiday-aware resolution ETA panel. |
| `/seller` | Authenticated Seller Refund Desk backed by `/api/v1/seller/refunds`. |
| `/console` | Client-store (`DuebackProvider`) support workbench & operations summary view. |
| `/live` | Password-gated, API-backed Operations & Trust Console (real-time polling, escalations, virtual clock controls, trust tiers). |
| `/embed` | Standalone storefront iframe widget with SMS confirmation, return photo upload (<= 3 MB), and calendar ETA report. |
| `/architecture` | Interactive React Flow diagram of all system layers and request flows. |

### API Overview (`docs/API.md`)
Full request/response contracts are documented in [`docs/API.md`](docs/API.md):
- **Health & Keep-Alive:** `GET /api/health` (reports `supabase` vs `memory` repo mode; pinged daily at `06:00 UTC` via [`vercel.json`](vercel.json) cron to keep Supabase active).
- **Marketplace v1 (`x-dueback-key` or `Authorization: Bearer`):**
  - `POST /api/v1/products/sync`
  - `POST /api/v1/orders`
  - `GET`, `POST /api/v1/cases`, `GET /api/v1/cases/:id?since=<version>` (`304` when unchanged)
  - `POST /api/v1/widget-token` (plus ShopKart-compatible `/api/v1/refunds` and `/api/v1/sessions`)
  - `GET`, `POST /api/v1/seller/refunds`
- **Embed Widget (`Authorization: Bearer <widget_jwt>` or `?token=`):**
  - `GET /api/v1/embed/cases/:id?since=<version>`
  - `POST /api/v1/embed/cases/:id/evidence` (`bank_sms` or `return_photo`, max 3 MB)
  - `GET /api/v1/embed/status`, `POST /api/v1/embed/confirm`
- **Operations Console (`x-console-password`):**
  - `GET /api/v1/console/cases?filter=stuck|overdue|resolved`
  - `POST /api/v1/console/cases/:id/{escalate,confirm-credit,request-evidence,set-deadline}`
  - `POST /api/v1/console/widget-token`
  - `GET /api/v1/console/risk/{customers,sellers}?tier=...`
  - `POST /api/v1/console/demo/{advance-clock,reset}`

### Database & Persistence
[`supabase/schema.sql`](supabase/schema.sql) defines five tables—`marketplaces`, `products`, `orders`, `cases` (`unique(marketplace_id, order_id)`), and append-only `case_events`—with Row-Level Security enabled and no public policies. Server routes authenticate via `SUPABASE_SERVICE_ROLE_KEY`. In development only, missing Supabase credentials fall back to an in-memory repository adapter; in production, missing credentials fail closed with `503 CONFIG_MISSING`.

### Tech Stack
- **Frontend / Framework:** Next.js 16.5 (App Router, Turbopack, `cacheComponents`, `partialPrefetching`), React 19, TypeScript 5, Tailwind CSS v4
- **Motion & Diagrams:** GSAP, Lenis, `@xyflow/react`, `@dagrejs/dagre`
- **Backend / Auth / Validation:** Supabase JS, `jose` (HS256 widget JWTs), Zod v4, `@google/genai`
- **Testing & Tooling:** Vitest, ESLint 10, `tsup`, zero-dep Node CLI (`packages/cli/index.js`)

---

## 5. Environment Variables

Copy [`.env.example`](.env.example) to `.env.local` (never commit `.env.local` or secrets):

| Variable | Scope | Purpose |
| :--- | :--- | :--- |
| `SUPABASE_URL` | Server | Supabase project URL. Required in production (`503` if absent). |
| `SUPABASE_SERVICE_ROLE_KEY` | Server | Service-role key used exclusively by server routes. |
| `JWT_SECRET` | Server | HS256 secret signing 30-minute case-scoped `/embed` widget JWTs. |
| `DEMO_API_KEY` | Server | Marketplace API key checked on `x-dueback-key` / `Bearer` (`REFUNDOS_SECRET` / `DUEBACK_SECRET` also accepted as fallbacks). |
| `DEMO_CONSOLE_PASSWORD` | Server | Password verified with constant-time compare on `x-console-password` routes and `/live`. |
| `GEMINI_API_KEY` | Server | Google Gemini API key used when `DEMO_AI_MODE=live`. |
| `GEMINI_MODEL` | Server | Gemini model ID (defaults to `gemini-2.5-flash`). |
| `DEMO_AI_MODE` | Server | `live` for Gemini extraction/vision or `fixtures` for deterministic offline mode. |
| `ALLOWED_ORIGINS` | Server / Config | Comma-separated origins allowed in `/embed` `CSP frame-ancestors` (e.g., `http://localhost:3001,https://dueback-shopkart.vercel.app`). |
| `NEXT_PUBLIC_SHOPKART_URL` | Client / Config | Optional deployed ShopKart URL for the *"See it in a store"* navbar link (hidden when unset). |

For the companion storefront (`examples/shopkart`):
- `DUEBACK_URL` — Dueback origin (`http://localhost:3000` locally, `https://due-back-ivory.vercel.app` in production). [`examples/shopkart/next.config.ts`](examples/shopkart/next.config.ts) exposes this as `NEXT_PUBLIC_DUEBACK_URL` for `<DuebackStatus />`.
- `NEXT_PUBLIC_DUEBACK_URL` — Optional explicit client-side override.
- `DUEBACK_SECRET` — Server-side marketplace key matching `DEMO_API_KEY` / `marketplaces.api_key`.

---

## 6. Running Locally

### Prerequisites
- Node.js 20+ and `npm`
- Optional: a Supabase project initialized with [`supabase/schema.sql`](supabase/schema.sql) (otherwise development uses the in-memory repository automatically).

### Setup & Start
```bash
# 1. Install root dependencies
npm install

# 2. Configure environment variables
cp .env.example .env.local
# Fill SUPABASE_*, JWT_SECRET, DEMO_API_KEY, DEMO_CONSOLE_PASSWORD, etc.

# 3. (Optional, with Supabase configured) Seed BazaarNorth demo orders, cases, and trust tiers
npm run seed:trust

# 4. Run Dueback on http://localhost:3000
npm run dev
```

To run the companion ShopKart storefront in a second terminal on `http://localhost:3001`:
```bash
npm --prefix examples/shopkart install
npm --prefix examples/shopkart run dev
```

Key local URLs:
- `http://localhost:3000` — Overview & interactive evidence workbench
- `http://localhost:3000/customer` — Customer dossier & calendar-aware ETA report
- `http://localhost:3000/seller` — Seller Refund Desk
- `http://localhost:3000/console` — Client-store Agent Console
- `http://localhost:3000/live` — Live API-backed Operations & Trust Console
- `http://localhost:3000/architecture` — System architecture map
- `http://localhost:3001` — ShopKart demo store embedding `/embed`

---

## 7. Running Tests & Checks

```bash
# Unit & integration test suite (Vitest)
npm run test

# TypeScript check
npx tsc --noEmit

# ESLint check
npm run lint

# End-to-end local API verification script (requires dev server on localhost:3000)
npm run test:golden
```

---

## 8. Deploying

1. **Database:** Run [`supabase/schema.sql`](supabase/schema.sql) in the Supabase SQL Editor, then seed initial data via `npm run seed:trust` (or `POST /api/v1/console/demo/reset`).
2. **Main App (Vercel):**
   - Import the repo with preset **Next.js** and root directory `./`.
   - Set all server environment variables from Section 5, including `ALLOWED_ORIGINS` containing your deployed storefront URL(s).
   - [`vercel.json`](vercel.json) schedules a daily `06:00 UTC` cron on `/api/health` to prevent free-tier Supabase pausing.
   - Production builds fail closed with `503 CONFIG_MISSING` if Supabase credentials or auth secrets are absent.
3. **ShopKart Example Store (Second Vercel Project):**
   - Import the same repo with preset **Next.js** and root directory `examples/shopkart`.
   - Set `DUEBACK_URL=https://due-back-ivory.vercel.app` and `DUEBACK_SECRET` (matching the main app's `DEMO_API_KEY`).
   - Update `ALLOWED_ORIGINS` and `NEXT_PUBLIC_SHOPKART_URL` on the main Dueback Vercel project to point to the deployed ShopKart URL, then redeploy.

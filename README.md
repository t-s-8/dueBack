# Dueback

**Neutral refund resolution & evidence layer for marketplaces and large sellers.**

> **Non-custodial by design:** Dueback moves no money, holds no customer funds, and initiates no payments. It reconciles state across all five parties involved in an online refund—**Marketplace**, **Seller**, **Payment Gateway**, **Acquiring Bank**, and **Issuing Bank**—and verifies confirmed inward bank credits before closing a case.

---

## 1. The Problem Dueback Solves

When a customer cancels or returns an order and the refund never reaches their bank account, funds stall across five disconnected ledgers. Each participant sees only its own slice:

- The marketplace marks a refund *"Paid"* once dispatched from its system.
- The seller may post an internal or truncated reference instead of a valid 12–22 character NPCI UTR/RRN.
- The payment gateway and acquiring bank hold settlement batches or fail reconciliation without notifying the customer.
- The issuing bank has no record of the marketplace order ID, leaving shoppers to manually chase support with screenshots.

*(Grievance scale cited in the project brief: Department of Consumer Affairs / PIB data for 25 Apr 2025 – 31 Jul 2026 reported ₹105+ crore across 1,66,189 refund-related grievances via the National Consumer Helpline, with ₹74+ crore from e-commerce.)*

---

## 2. What Dueback Does

1. **Separates the Three Refund States (`Initiated`, `Processed`, `Credited`)** — never collapsing *"refund sent"* into *"money received"*.
2. **Detects the Exact Break & Holding Party** — runs deterministic policy rules ([`src/lib/dueback-engine.ts`](src/lib/dueback-engine.ts)) to identify where money stopped and routes deadline-bound escalations to the responsible counterparty.
3. **Verifies Customer Evidence Without AI Hallucinations** — parses bank SMS/statement lines and inspects return photos (`@google/genai` when live, deterministic fixtures offline) solely for extraction/comparison; only strict deterministic checks (valid 12–22 char UTR/RRN + exact `amountInr` + `credit` direction) resolve a case.
4. **Computes Calendar & Holiday-Adjusted ETAs** — [`src/lib/resolution-calendar.ts`](src/lib/resolution-calendar.ts) attributes fault (`E-com Issue`, `Seller Issue`, `Payment Gateway Issue`, `Bank Issue`), highlights National Consumer Helpline (`1915`) escalation readiness, lists automated on-behalf steps, and adjusts resolution windows for Sundays, 2nd/4th Saturdays (RBI clearing holidays), and Indian bank/department holidays.
5. **Embeddable Storefront Widget & CLI** — merchants install [`packages/cli/index.js`](packages/cli/index.js) (`dueback init`), cancel orders server-to-server, and embed `/embed?token=<jwt>` inside an iframe locked via `CSP frame-ancestors`.
6. **Live Operations Console & Advisory Trust Scoring** — password-gated [`/live`](src/app/live/page.tsx) console with real-time case polling, demo SLA clock controls, and recency-weighted customer/seller risk tiers (`TRUSTED`, `WATCH`, `REVIEW_REQUIRED`, `INSUFFICIENT_HISTORY`) that never penalize customers for payment-rail breaks.

---

## 3. Core Domain Model

### Three Separated States
| State | Meaning |
| :--- | :--- |
| **`Initiated`** | Order cancelled/returned on the marketplace and refund obligation opened. |
| **`Processed`** | Seller or gateway supplied a settlement reference / batch instruction. |
| **`Credited`** | Customer's issuing bank ledger verified inward credit (valid UTR/RRN + matching INR amount + credit phrasing). |

### Four Deterministic Break Types
| Break Type | Rule ID | Condition & Holding Party |
| :--- | :--- | :--- |
| **`paid_not_credited`** | `RULE-PNC-04` | Seller/gateway marked refund paid, but UTR is missing/invalid or zero inward credit exists at issuing bank → routes to **Acquiring Bank** / **Issuing Bank**. |
| **`no_reference`** | `RULE-NOREF-02` | Refund initiated past window without any valid UTR/RRN → routes to **Seller**. |
| **`stuck_settlement`** | `RULE-STUCK-03` | Payment gateway holds refund past settlement window (`wallet` 1d, `upi` 2d, `netbanking` 5d, `card`/`cod` 7d demo windows) → routes to **Payment Gateway**. |
| **`duplicate_debit`** | `RULE-DUP-01` | Customer charged twice with only one refund issued → routes to **Acquiring Bank**. |

*(Healthy in-progress cases start with `breakType: 'none'` and `status: 'opened'`. Return photo mismatches with `sameProductLikelihood < 0.4` or `modelMatch: false` flag `EVIDENCE_MISMATCH` and route to human review.)*

---

## 4. Architecture & Key Surfaces

```
Storefront (examples/shopkart :3001)
   ├── POST /api/dueback/cancel (Bearer DUEBACK_SECRET)
   └── <iframe src="<DUEBACK_URL>/embed?token=<30m HS256 JWT>">
            │
            ▼
Dueback Next.js 16 App (:3000)
   ├── UI Routes: /, /customer, /seller, /console, /live, /embed, /architecture
   ├── Pure Domain Logic: src/lib/dueback-engine.ts, src/lib/resolution-calendar.ts
   ├── Server Services: src/server/case-service.ts, auth.ts, clock.ts, refund-views.ts
   ├── AI Extraction: src/server/ai/index.ts (@google/genai or offline fixtures)
   ├── Trust Scoring: src/server/trust/index.ts (advisory on-read scoring)
   └── Persistence: src/server/repos/ (Supabase Postgres + RLS; dev-only memory fallback)
```

### API Overview (`docs/API.md`)
Full request/response schemas live in [`docs/API.md`](docs/API.md). Core routes under `/api/`:
- **Health:** `GET /api/health` (`supabase` vs `memory` repo mode)
- **Marketplace v1 (`x-dueback-key` or `Authorization: Bearer`):**
  - `POST /api/v1/products/sync`
  - `POST /api/v1/orders`
  - `GET`, `POST /api/v1/cases`, `GET /api/v1/cases/:id?since=<version>` (`304` if unchanged)
  - `POST /api/v1/widget-token` (plus ShopKart-compatible `/api/v1/refunds` and `/api/v1/sessions`)
  - `GET`, `POST /api/v1/seller/refunds` (authenticated marketplace key required)
- **Shopper Widget (`Authorization: Bearer <widget_jwt>` or `?token=`):**
  - `GET /api/v1/embed/cases/:id?since=<version>`, `POST /api/v1/embed/cases/:id/evidence` (`bank_sms` or `return_photo` max 3 MB)
  - `GET /api/v1/embed/status`, `POST /api/v1/embed/confirm`
- **Operations Console (`x-console-password`):**
  - `GET /api/v1/console/cases?filter=stuck|overdue|resolved`
  - `POST /api/v1/console/cases/:id/{escalate,confirm-credit,request-evidence,set-deadline}`
  - `POST /api/v1/console/widget-token`
  - `GET /api/v1/console/risk/{customers,sellers}?tier=...`
  - `POST /api/v1/console/demo/{advance-clock,reset}`

---

## 5. Environment Variables

Copy `.env.example` to `.env.local` (never commit `.env.local` or real secret values):

| Variable | Scope | Purpose |
| :--- | :--- | :--- |
| `SUPABASE_URL` | Server | Supabase project URL (`https://<ref>.supabase.co`). Required in production (`503 config_missing` if absent). |
| `SUPABASE_SERVICE_ROLE_KEY` | Server | Supabase service-role key bypassing RLS strictly inside server routes. |
| `JWT_SECRET` | Server | HS256 signing secret for 30-minute case-scoped `/embed` widget JWTs. |
| `DEMO_API_KEY` | Server | Marketplace API key checked on `x-dueback-key` / `Bearer` (`REFUNDOS_SECRET` / `DUEBACK_SECRET` also accepted). |
| `DEMO_CONSOLE_PASSWORD` | Server | Shared secret verified with constant-time compare on `x-console-password` routes and `/live`. |
| `GEMINI_API_KEY` | Server | Google Gemini API key used by `@google/genai` when `DEMO_AI_MODE=live`. |
| `GEMINI_MODEL` | Server | Gemini model ID (defaults to `gemini-2.5-flash`). |
| `DEMO_AI_MODE` | Server | `live` to call Gemini (`GEMINI_API_KEY` required), or `fixtures` for offline deterministic mode. |
| `ALLOWED_ORIGINS` | Server / Config | Comma-separated origins permitted in `/embed` `CSP frame-ancestors` and `/api/v1/*` CORS (e.g., `http://localhost:3001,https://your-shopkart.vercel.app`). **Must include the deployed ShopKart origin** in Vercel or the iframe is silently blocked by the browser. |
| `NEXT_PUBLIC_SHOPKART_URL` | Client / Config | Optional deployed ShopKart storefront URL (`https://your-shopkart.vercel.app`) for the `"See it in a store"` link in the top navbar. Hidden entirely when unset. |

For the example store (`examples/shopkart/.env.local` locally, or Vercel env vars in production):
- `DUEBACK_URL` — Dueback origin (e.g., `http://localhost:3000` locally, `https://due-back-ivory.vercel.app` in production; exposed as `NEXT_PUBLIC_DUEBACK_URL` by `examples/shopkart/next.config.ts` for `<DuebackStatus />`, falling back to `http://localhost:3000` only when `NODE_ENV === 'development'`).
- `NEXT_PUBLIC_DUEBACK_URL` — Optional explicit client-side override if set separately from `DUEBACK_URL`.
- `DUEBACK_SECRET` — Server-side marketplace key matching `DEMO_API_KEY` / `marketplaces.api_key`.

---

## 6. Running Locally

### Prerequisites
- Node.js 20+ and `npm`
- Optional: a Supabase project initialized with [`supabase/schema.sql`](supabase/schema.sql) (if omitted in development, Dueback automatically uses its in-memory repository adapter).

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

To run the companion ShopKart demo storefront in a second terminal on `http://localhost:3001`:
```bash
npm --prefix examples/shopkart install
npm --prefix examples/shopkart run dev
```

Key local URLs:
- `http://localhost:3000` — Product story & interactive evidence workbench
- `http://localhost:3000/customer` — Customer dossier & holiday-aware resolution report
- `http://localhost:3000/seller` — Seller Refund Desk (requires `x-dueback-key` / `DEMO_API_KEY`)
- `http://localhost:3000/live` — API-backed Operations & Trust Console (requires `DEMO_CONSOLE_PASSWORD`)
- `http://localhost:3000/architecture` — Interactive system architecture map
- `http://localhost:3001` — ShopKart demo order page embedding `/embed`

---

## 7. Running Tests & Checks

```bash
# Unit & integration suite (Vitest, runs against in-memory repos with mocked AI when testing live path)
npm run test

# TypeScript check
npx tsc --noEmit

# ESLint check
npm run lint

# End-to-end local API verification script (requires dev server running on localhost:3000)
npm run test:golden
```

---

## 8. Deploying

1. **Database:** Run [`supabase/schema.sql`](supabase/schema.sql) in the Supabase SQL Editor to create all five tables (`marketplaces`, `products`, `orders`, `cases`, `case_events`), indexes, and strict RLS policies. Seed initial marketplace data via `npm run seed:trust` (or `POST /api/v1/console/demo/reset`).
2. **Application (Vercel):**
   - Import the repository with framework preset **Next.js** and root directory `./`.
   - Set all server environment variables from Section 5 (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, `DEMO_API_KEY`, `DEMO_CONSOLE_PASSWORD`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `DEMO_AI_MODE`, and `ALLOWED_ORIGINS` set to your deployed storefront origins).
   - Deploy (`npm run build` / `npm start`). In production (`NODE_ENV=production`), missing Supabase credentials or auth secrets fail closed with `503 config_missing`.
3. **ShopKart Example Store (Second Vercel Project):**
   - Import the same repository as a second Vercel project with framework preset **Next.js** and root directory `examples/shopkart`.
   - Set `DUEBACK_URL=https://due-back-ivory.vercel.app` and `DUEBACK_SECRET` (matching the main app's `DEMO_API_KEY` / `marketplaces.api_key`). Optionally set `NEXT_PUBLIC_DUEBACK_URL=https://due-back-ivory.vercel.app` if configuring client and server separately.
   - Deploy to get the live ShopKart URL (e.g., `https://<your-shopkart>.vercel.app`).
   - In the **main dueBack Vercel project**, set:
     - `ALLOWED_ORIGINS=https://<your-shopkart>.vercel.app` (or comma-separated with any other storefronts — required so `CSP frame-ancestors` allows `/embed` to load inside ShopKart)
     - `NEXT_PUBLIC_SHOPKART_URL=https://<your-shopkart>.vercel.app` (surfaces the `"See it in a store"` nav link)
   - Redeploy the main dueBack project so `NEXT_PUBLIC_SHOPKART_URL` and the updated `CSP frame-ancestors` header take effect.
4. **Live URL:** *Main app URL documented in deployment config: `https://due-back-ivory.vercel.app` (not verified via Vercel CLI from this workspace).*

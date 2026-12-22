# Dueback — Project Context & Architecture

> Single source of truth for the **Dueback** (formerly *RefundOS*) codebase, design system, backend repositories, APIs, CLI, demo store, and current build status.
> **Repository**: `https://github.com/t-s-8/dueBack.git` (`main` holds baseline/UI/seed updates; feature work lives on `a/*` branches).

---

## 1. Project Overview & Problem Domain

- **Event & Scope**: CMRIT Code Rush 2.0, Finance Track (11–12 December 2026), team of 3, 24-hour build.
- **What Dueback Is**: A neutral refund resolution layer for marketplaces and large sellers. **It moves no money, holds no funds/custody, and initiates no payments.**
- **The Problem**: When an initiated refund is never credited, funds are stalled across five parties—**Marketplace**, **Seller**, **Payment Gateway**, **Acquiring Bank**, and **Issuing Bank**. Each sees only its own ledger, leaving the customer to reconcile screenshots, UTRs, and bank entries manually.
- **Official Grievance Scale (Cited in Brief)**: Department of Consumer Affairs (PIB, 9 September 2026) reported the National Consumer Helpline facilitated **Rs 105+ crore** across **1,66,189** refund-related grievances between 25 April 2025 and 31 July 2026, with e-commerce accounting for **Rs 74+ crore** (measures grievance volume, not addressable market).
- **Core Solution Rules**:
  1. **Three states never merged**: `Initiated`, `Processed`, and `Credited` are always tracked separately.
  2. **The Four Breaks**:
     - `paid_not_credited` (`RULE-PNC-04`, v2.1, eff. 2026-04-01): Refund marked paid, but UTR is wrong, missing, or absent at the issuing bank.
     - `no_reference` (`RULE-NOREF-02`, v1.8, eff. 2026-01-15): Seller marked refund processed without a UTR or RRN.
     - `stuck_settlement` (`RULE-STUCK-03`, v2.0, eff. 2026-03-01): Gateway holds refund past its demo settlement window.
     - `duplicate_debit` (`RULE-DUP-01`, v1.5, eff. 2025-11-01): Payment captured twice, one refund issued, second debit unrefunded.
  3. **Deterministic Decisions**: Pure rules (`src/lib/dueback-engine.ts`) and reference matching decide break types, holding parties, demo deadlines, and case resolution (`credit` resolves **only** when UTR is valid AND amount matches `amountInr` AND phrasing is credit). AI extraction (`src/server/ai/index.ts`) is strictly extraction/comparison; it never resolves or rejects a case on its own. Ambiguous rules set `ruleMatch.unclearReason` and route to human review without inventing deadlines.
  4. **Flagship Demo Case**: `#RF-2026-4999` — Order `ORD-88412`, `₹4,999`, `Paid, not credited`.

---

## 2. Tech Stack & Configuration

- **Framework**: Next.js `16.5.1` (App Router, Turbopack, `cacheComponents: true`, `partialPrefetching: true`)
- **Language**: TypeScript (`^5`, strict mode) + React `19.3.1`
- **Package Manager**: `npm`
- **Styling**: Tailwind CSS v4 (`@tailwindcss/turbopack`) + custom CSS tokens (`src/styles/tokens.css`) + motion utilities (`src/motion/kit.css`)
- **Animation & Diagrams**: `gsap` (`^3.15.1`), `lenis` (`^1.3.30`), `@xyflow/react` (`^13.1.0`), `@dagrejs/dagre` (`^3.1.5`)
- **Backend / Auth / Validation**: `@supabase/supabase-js` (`^2.120.0`), `jose` (`^6.3.1`, HS256 widget JWTs), `zod` (`^4.6.7`), `@google/genai` (`^3.9.0`)
- **Testing & Bundling**: `vitest` (`^4.1.12`), `tsup` (`^9.0.0`)
- **Database Strategy (`src/server/repos/index.ts`)**:
  - **Supabase** (`src/server/repos/supabase.ts` + `supabase/schema.sql` with RLS enabled and server-only service-role client) whenever `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set.
  - **In-memory fallback** (`src/server/repos/memory.ts`, default marketplace `MKT-BAZAARNORTH`) **only** when `NODE_ENV !== 'production'`.
  - **Production fail-closed**: Throws `ConfigMissingError` (`503 { error: { code: 'config_missing' } }`) in production if Supabase credentials are missing.
  - Note: Client-side `/console` and `/customer` demo views still use `DuebackProvider` (`localStorage` key `dueback-cases-v1`), while all `/api/v1/*`, `/embed`, `/seller`, and `/api/health` routes run through `RepoBundle` + `case-service`.

### Environment Variables (Names Only)
Documented in `.env.example` (secrets belong in gitignored `.env.local` only):
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` — Supabase project URL and service-role key.
- `JWT_SECRET` — HS256 secret for 30-minute scoped widget JWTs (`caseId`, `customerId`, `marketplaceId`, `exp`).
- `DEMO_API_KEY` — Marketplace API key (`x-dueback-key` / `Authorization: Bearer`); `DUEBACK_SECRET` and `REFUNDOS_SECRET` are also accepted as legacy fallbacks.
- `DEMO_CONSOLE_PASSWORD` — Constant-time verified password header (`x-console-password`) for `/api/v1/console/*`.
- `GEMINI_API_KEY`, `GEMINI_MODEL`, `DEMO_AI_MODE` (`fixtures` stub currently active in `src/server/ai/index.ts`).
- `ALLOWED_ORIGINS` — Comma-separated origins allowed to frame `/embed` in `CSP frame-ancestors` (plus `'self'`) and used for `/api/v1/*` CORS headers (`next.config.ts`). Defaults to `http://localhost:3001`.

---

## 3. Design System (*The Clearinghouse Proof Sheet*)

- **Palette** (`src/styles/tokens.css`):
  - **Major 1 (Canvas)**: Warm Archival Paper `--page: #f5f1e8`, `--surface: #faf7f0`, `--surface-2: #efeae0`
  - **Major 2 (Ink / Dark Chapter)**: Ledger Iron `--ink: #181a1d`, `--surface-dark: #1d2227`, `--ink-on-dark: #f5f1e8`
  - **Intent Accent**: Clearinghouse Vermilion `--accent: #b83b28` (`--accent-hover: #9e2f1e`, `--accent-ink: #8f291a`) — strictly no neon
  - **Status Tones**: Sage `--sage: #2a6b4f`, Amber `--amber: #a66a1f`, Slate `--slate: #52606d`
- **Typography** (`src/app/layout.tsx` via `next/font/google`):
  - Display: `Instrument Serif` (`--font-display`)
  - Body / UI: `DM Sans` (`--font-sans`)
  - Tabular Refs / Codes: `JetBrains Mono` (`--font-mono`)
- **Icons**: Custom hand-drawn 24×24 SVGs (`src/components/icons.tsx`, `DuebackMark`, `src/app/icon.svg`).

---

## 4. Main App Structure (`src/`)

### Pages & UI Routes
| Route | File | Purpose |
|---|---|---|
| `/` | `src/app/page.tsx` + `src/components/landing-story.tsx` | Editorial story, interactive hero + CLI bar, 5-party alignment (`#blind-chain`), 3-state & 4-break switcher (`#three-states`), live evidence workbench (`#live-proof`) with problem screenshots (`public/evidence/*`), NCH scale, pilot metrics. |
| `/customer` | `src/app/customer/page.tsx` | Client-store (`DuebackProvider`) shopper status view with plain-language summary, holding party, 3 states, 5-party trail, SMS/UTR verification, and intake form. |
| `/console` | `src/app/console/page.tsx` | Client-store (`DuebackProvider`) support workbench & Operations Queue tab + audit JSON export. |
| `/seller` | `src/app/seller/page.tsx` | Seller Refund Desk UI polling `GET /api/v1/seller/refunds` and submitting bank references (`POST /api/v1/seller/refunds`). |
| `/embed` | `src/app/embed/page.tsx` + `src/components/embed-client.tsx` | Standalone iframe widget (`?token=...&accent=...`). Verifies `jose` widget JWT (`verifyWidgetTokenFromValue`), loads `Case` via `loadCaseWithOverdueRefresh` + `caseToEmbedPayload`, renders **No proof** / **Claimed** / **Proven: credit confirmed**, and polls `/api/v1/embed/status` + submits SMS to `/api/v1/embed/confirm`. |
| `/architecture` | `src/app/architecture/page.tsx` + `src/components/architecture-graph.tsx` | Interactive React Flow architecture diagram (`src/data/architectureData.ts`) showing the 6 layers and guided judge flows. |

### Backend & Repository Layer (`src/server/` & `supabase/`)
| File | Role |
|---|---|
| `supabase/schema.sql` | Postgres tables: `marketplaces`, `products`, `orders`, `cases` (`unique(marketplace_id, order_id)`), `case_events` (append-only), indexes, and RLS enabled with no public policies. |
| `src/lib/api-types.ts` & `docs/API.md` | Shared TypeScript contracts (`Case`, `Product`, `Order`, `CaseEvent`, `EvidenceResult`, `RiskRow`) and full API spec (`src/lib/fixtures/*.json`). |
| `src/server/repos/{types,memory,supabase,index}.ts` | `RepoBundle` (`CaseRepo`, `EventRepo`, `ProductRepo`, `OrderRepo`, `MarketplaceRepo`) with optimistic version locking (`409` on stale version) and fail-closed prod selector. |
| `src/server/auth.ts` | `authenticateMarketplace`, `authenticateConsole`, `resolveDefaultMarketplace`, `signWidgetToken`, `verifyWidgetToken`, `verifyWidgetTokenFromValue`. |
| `src/server/clock.ts` | Demo virtual clock (`marketplaces.config.clockOffsetHours`) + idempotent `refreshCaseOverdue()`. |
| `src/server/case-service.ts` | Orchestrates `createCaseOrReplay`, `loadCaseWithOverdueRefresh`, `mutateCase`, `ingestEmbedEvidence`, `escalateWithEngine`, `confirmCreditWithEngine`, `closeUnresolvedWithEngine`. |
| `src/server/refund-views.ts` | Projects `Case` <-> `EmbedRefundPayload` (`caseToEmbedPayload`, `applySellerBankReferenceToCase`) for `/embed`, `/api/v1/embed/*`, and `/api/v1/seller/refunds`. |
| `src/server/trust/{index,seed-data}.ts` | Recency-weighted customer & seller risk scoring (`0.5^(ageDays/60)`, rail-break exclusion, `TRUSTED`/`WATCH`/`REVIEW_REQUIRED`/`INSUFFICIENT_HISTORY`) and deterministic seed generator (15 customers, 8 sellers, ~220 orders, 60 cases). |
| `src/server/ai/index.ts` | `analyzeEvidence()` stub returning fixture/extracted signals without altering rules outcomes. |

### API Endpoints (`src/app/api/`)
- **Health**: `GET /api/health` (`getRepoMode` / `isDatabaseConfigured`)
- **Marketplace v1 (`x-dueback-key` / `Bearer`)**:
  - `POST /api/v1/products/sync`
  - `POST /api/v1/orders`
  - `GET / POST /api/v1/cases`, `GET /api/v1/cases/:id` (`?since=<version>` returns `304`)
  - `POST /api/v1/widget-token` (and legacy compatibility adapters `POST /api/v1/refunds`, `POST /api/v1/sessions` on `repos` + `case-service`)
- **Embed Widget**:
  - Spec v1 (Bearer JWT): `GET /api/v1/embed/cases/:id` (`?since=`), `POST /api/v1/embed/cases/:id/evidence` (`bank_sms` or `return_photo` max 3 MB)
  - EmbedClient compatibility (repos-backed): `GET /api/v1/embed/status`, `POST /api/v1/embed/confirm`
- **Seller Desk (repos-backed)**: `GET / POST /api/v1/seller/refunds` (records `actor: 'seller'` event via `mutateCase`)
- **Console (`x-console-password`)**:
  - `GET /api/v1/console/cases` (`?filter=stuck|overdue|resolved`)
  - `POST /api/v1/console/cases/:id/{escalate,confirm-credit,request-evidence,set-deadline}`
  - `POST /api/v1/console/widget-token`
  - `GET /api/v1/console/risk/{customers,sellers}` (`?tier=`)
  - `POST /api/v1/console/demo/{advance-clock,reset}`

*(Note: `src/lib/server-refunds.ts` has been removed on `a/a5-unify`; all server APIs now share the single `RepoBundle` + `case-service` path.)*

### Pure Engine & Motion Kit
- `src/lib/dueback-engine.ts` — Server-safe, zero DOM/storage dependencies; pure transitions `createCase`, `applyEvidence`, `escalate`, `confirmCredit`, `markOverdue`, `closeUnresolved`, `mapBankDirection`, `unmapBankDirection`, payment-method demo deadlines (wallet 1d, upi 2d, netbanking 5d, card/cod 7d).
- `src/lib/dueback-store.tsx` — Client React context wrapping the pure engine in `localStorage`.
- `src/motion/` — `gsap.ts`, `intro-gate.ts`, `smooth-scroll.tsx`, `reveal.tsx`, `chapter.tsx`, `page-transition.tsx`, `text.tsx`, `kit.css`.

---

## 5. CLI, Demo Store & Scripts (`packages/cli`, `examples/shopkart`, `scripts/`)

- **Integration CLI (`packages/cli/index.js`)**: Zero-dep `dueback init` scaffolder creating `.env.local` (`DUEBACK_URL`, `DUEBACK_SECRET`), `/api/dueback/cancel/route.ts`, and `components/DuebackStatus.tsx`.
- **ShopKart Demo Store (`examples/shopkart/`, port `3001`)**: Excluded from root `tsconfig.json` / `eslint.config.mjs`. Cancelling `ORD-88412` (`₹4,999`) calls `/api/dueback/cancel` → `POST /api/v1/refunds` + `POST /api/v1/sessions` → embeds `<iframe src="http://localhost:3000/embed?token=...">`.
- **Seed & Verification Scripts**:
  - `scripts/seed.ts` — Keshav's minimal upsert for `marketplaces.id = 'shopkart'` with `DUEBACK_SECRET`.
  - `scripts/seed-trust.ts` (`npm run seed:trust`) — Upserts `'bazaarnorth'` with `DEMO_API_KEY` and seeds 15 customers, 8 sellers, ~220 orders, and 60 cases.
  - `scripts/golden-path.ts` (`npm run test:golden`) — 9-step integration runner against `http://localhost:3000`.

---

## 6. Branch Status, Verification & Open Issues

- **Git Status (as of 2026-12-12)**:
  - `origin/main` is at `8943d58`.
  - Work across tasks A0–A5 is implemented on branches (`a/a0-contract` → `a/a1-engine` → `a/a2-api` → `a/a3-trust` → `a/a4-integration` → `a/a5-unify` at `9e6adb6`, pushed to `origin/a/a5-unify` and merged with `origin/main`). Not yet merged into `main`.
- **Verified Passing on `a/a5-unify` (`9e6adb6`)**:
  - `npx tsc --noEmit` — passes (0 errors).
  - `npx vitest run` — passes (**5 files, 41/41 tests**: `a0-contract`, `dueback-engine`, `a2-api`, `a3-trust`, `a5-unify`).
  - `npx eslint` on all A5 touched files — passes (0 errors, 0 warnings).
  - Note: `npm run build` in this sandboxed shell fails only if `next/font/google` cannot fetch Google Fonts; Vercel handles production builds. Also Supabase TLS is unreachable from the sandbox shell, so run `npm run seed:trust` and `npm run test:golden` directly from your local terminal.
- **Open Issues / Caveats**:
  1. **API key collision risk between `seed.ts` and `seed-trust.ts`**: `supabase.ts`'s `findByApiKey()` uses `.maybeSingle()`. Do not seed two marketplaces (`shopkart` and `bazaarnorth`) with the exact same key string; recommended setup is `npm run seed:trust` (`bazaarnorth` owning `DEMO_API_KEY`) and setting ShopKart's `DUEBACK_SECRET` equal to `DEMO_API_KEY`.
  2. **`/console` & `/customer` UI pages**: Still use client-side `DuebackProvider` (`localStorage`), not `/api/v1/console/cases`.
  3. **`src/data/architectureData.ts`**: Contains 3 label strings mentioning the now-deleted `src/lib/server-refunds.ts`.

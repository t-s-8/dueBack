# Dueback — Project Context & Architecture

> Single source of truth for the **Dueback** (formerly *RefundOS*) codebase, design system, APIs, CLI, demo store, and current build status.
> **Repository**: `https://github.com/t-s-8/dueBack.git` (`main` branch; always run `git pull` before `git push`).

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
     - `stuck_settlement` (`RULE-STUCK-03`, v2.0, eff. 2026-03-01): Gateway holds refund past its settlement window.
     - `duplicate_debit` (`RULE-DUP-01`, v1.5, eff. 2025-11-01): Payment captured twice, one refund issued, second debit unrefunded.
  3. **Deterministic Decisions**: Rules and reference matching decide financial outcomes and holding parties. AI/extraction is scoped strictly to document/SMS parsing and plain-language summaries. Ambiguous rules never invent deadlines.
  4. **Flagship Demo Case**: `#RF-2026-4999` — Order `ORD-88412`, `₹4,999`, `Paid, not credited`.

---

## 2. Tech Stack & Configuration

- **Framework**: Next.js `16.5.1` (App Router, Turbopack, `cacheComponents: true`, `partialPrefetching: true`)
- **Language**: TypeScript (`^5`, strict mode) + React `19.3.1`
- **Package Manager**: `npm`
- **Styling**: Tailwind CSS v4 (`@tailwindcss/turbopack`) + custom CSS tokens (`src/styles/tokens.css`) + motion utilities (`src/motion/kit.css`)
- **Animation**: `gsap` (`ScrollTrigger`, `SplitText`, `CustomEase`) + `lenis` smooth scrolling
- **Database / Auth**: None yet in this repo; uses in-memory server storage (`Map` on `globalThis`) for `/api/v1/*` and `localStorage` (`dueback-cases-v1`) for the interactive UI demo.

### Environment Variables (Names Only)
Defined in `.env.local` (gitignored) and documented in `.env.example`:
- `DUEBACK_SECRET` — Bearer token for `/api/v1/refunds` and `/api/v1/sessions`, and HMAC-SHA256 signing key for `/embed` session tokens.
- `DUEBACK_URL` (in store `.env.local`) — Base URL of the Dueback server (e.g. `http://localhost:3000`).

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
- **Icons**: 100% custom hand-drawn 24×24 SVGs (`src/components/icons.tsx`, `DuebackMark`, `src/app/icon.svg`). No external icon libraries.

---

## 4. Main App Structure (`src/`)

### Pages & Routes
| Route | File | Purpose |
|---|---|---|
| `/` | `src/app/page.tsx` + `src/components/landing-story.tsx` | 7-beat editorial story, scrubbed 5-party alignment chapter (`#blind-chain`), interactive 3-state & 4-break switcher (`#three-states`), live `₹4,999` evidence extractor & escalation workbench (`#live-proof`), deterministic architecture, NCH scale, pilot metrics & pricing hypothesis. |
| `/customer` | `src/app/customer/page.tsx` | Shopper live status view: plain-language summary, holding party, 3 separated states, 5-party trail, SMS/UTR upload (auto-resolves on valid 12–22 char credit UTR), append-only timeline, and "+ Raise Stuck Refund" intake form. |
| `/console` | `src/app/console/page.tsx` | Support agent workbench (filterable by break/overdue/resolved, rule citations, 1-action escalation dispatch, overdue demo toggle, UTR credit confirmation) + Operations Queue analytics tab + JSON audit export. |
| `/embed` | `src/app/embed/page.tsx` | Standalone iframe-embeddable card (`?token=...&accent=...`, no navbar, no intro animation). Verifies 30-min signed token and renders Order ID, Amount, and status: red **No proof** (no `bankReference`) or amber **Claimed** (`bankReference` present). Never shows green. |

### Server APIs & Shared Store
| Endpoint / Module | Purpose |
|---|---|
| `src/lib/server-refunds.ts` | Shared `globalThis.__duebackRefunds` `Map` keyed by `orderId` (upserts so duplicate `orderId` updates instead of duplicating), `verifyBearerAuth()`, `signSessionToken()` (30-min HMAC-SHA256), `verifySessionToken()`. |
| `POST /api/v1/refunds` (`src/app/api/v1/refunds/route.ts`) | Protected by `Authorization: Bearer <DUEBACK_SECRET>`. Validates `{ orderId, amount, status, bankReference? }` and upserts into shared memory. |
| `POST /api/v1/sessions` (`src/app/api/v1/sessions/route.ts`) | Protected by `Authorization: Bearer <DUEBACK_SECRET>`. Accepts `{ orderId }` and returns `{ ok, orderId, token, expiresAt, embedUrl }`. |
| `next.config.ts` | Sets `Content-Security-Policy: frame-ancestors *` on `/embed` so third-party stores can embed it in an `<iframe>`. |

### Client Engine & Motion Kit
- `src/lib/dueback-engine.ts` — Types, 5-party metadata, 4-break rules, `extractEvidenceFromText()`, `isValidBankUtr()`, `BRIEF_FACTS`, and 5 synthetic `.example` cases.
- `src/lib/dueback-store.tsx` — `DuebackProvider` & `useDueback()` (`localStorage` key `dueback-cases-v1`).
- `src/motion/` — `gsap.ts`, `intro-gate.ts`, `smooth-scroll.tsx`, `reveal.tsx`, `chapter.tsx`, `page-transition.tsx`, `text.tsx`, `kit.css`.

---

## 5. CLI & Example Store (`packages/cli` & `examples/shopkart`)

### Integration CLI (`packages/cli/index.js`)
Plain Node.js script (`dueback init`, no external dependencies) run from inside a Next.js App Router store:
```bash
node ../../packages/cli/index.js init
```
1. Verifies `package.json` has `next` and an `app/` or `src/app/` directory exists.
2. Prompts (or accepts `--url`, `--secret`, `--accent`, `--yes`) for Dueback URL, secret key, and accent colour.
3. Lists planned files, asks `yes/no` before writing, and is **idempotent** (running twice skips existing keys/files).
4. Creates/updates:
   - `.env.local` (`DUEBACK_URL`, `DUEBACK_SECRET`)
   - `<appDir>/api/dueback/cancel/route.ts` (calls `/api/v1/refunds` + `/api/v1/sessions`, returns `{ ok: false }` gracefully if unreachable)
   - `<baseDir>/components/DuebackStatus.tsx` (renders `<iframe>` to `/embed?token=...&accent=...`, or `null` if no token)

### Demo Store (`examples/shopkart/`)
- Standalone Next.js app on **port `3001`** (`npm --prefix examples/shopkart run start`).
- Excluded from root `tsconfig.json` and `eslint.config.mjs`.
- `examples/shopkart/src/app/page.tsx`: Plain white/blue "ShopKart" **My Orders** page with order `ORD-88412` (`Wireless Earbuds`, `₹4,999`). Clicking "Cancel order" sets `Cancelled. Refund initiated.`, calls `POST /api/dueback/cancel`, and renders `<DuebackStatus token={token} />` under a "Refund tracker" heading if a token is returned.
- CLI-generated files present in `examples/shopkart/`: `.env.local`, `src/app/api/dueback/cancel/route.ts`, `src/components/DuebackStatus.tsx`.

---

## 6. Running Locally & Current Verification Status

- **Main Dueback App (port `3000`)**: `npm run dev` or `npx next start -p 3000`
- **ShopKart Demo Store (port `3001`)**: `npm --prefix examples/shopkart run dev` or `npm --prefix examples/shopkart run start`
- **Verified Passing**:
  - `npx tsc --noEmit` (root) — passes
  - `npm run build` (root) — passes (routes: `/`, `/customer`, `/console`, `/embed`, `/api/v1/refunds`, `/api/v1/sessions`, `/icon.svg`)
  - `npm run build` (`examples/shopkart`) — passes (routes: `/`, `/api/refundos/cancel`)
- **Known ESLint Notes (`npm run lint`)**:
  - React 19 compiler lint errors in `src/components/intro-seal.tsx`, `src/lib/dueback-store.tsx` (`react-hooks/set-state-in-effect`), and `src/motion/text.tsx` (`react-hooks/refs`), plus unused `PARTY_META` warning in `src/app/console/page.tsx` and `exhaustive-deps` warnings in `src/motion/page-transition.tsx`.

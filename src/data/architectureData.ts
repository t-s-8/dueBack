export type ArchCategory = 'frontend' | 'api' | 'engine' | 'data' | 'external';

export type ArchIconKey =
  | 'store'
  | 'dossier'
  | 'chain'
  | 'loupe'
  | 'stamp'
  | 'break'
  | 'bank'
  | 'verified';

export interface ArchNodeDef {
  id: string;
  layer: string;
  title: string;
  subtitle: string;
  category: ArchCategory;
  icon: ArchIconKey;
  modulePath: string;
  childrenIds: string[];
  overview: string;
  techStack: string[];
  protocols: string[];
  dataFlowNotes: string[];
}

export interface ArchEdgeDef {
  id: string;
  source: string;
  target: string;
  label?: string;
}

export const CATEGORY_META: Record<
  ArchCategory,
  { label: string; accent: string; softBg: string; border: string }
> = {
  frontend: {
    label: 'Frontend & Embed',
    accent: '#181A1D',
    softBg: 'rgba(24, 26, 29, 0.06)',
    border: 'rgba(24, 26, 29, 0.22)',
  },
  api: {
    label: 'API & Security',
    accent: '#B83B28',
    softBg: 'rgba(184, 59, 40, 0.08)',
    border: 'rgba(184, 59, 40, 0.28)',
  },
  engine: {
    label: 'Rules & AI Boundary',
    accent: '#A66A1F',
    softBg: 'rgba(166, 106, 31, 0.10)',
    border: 'rgba(166, 106, 31, 0.28)',
  },
  data: {
    label: 'Ledger & QA',
    accent: '#2A6B4F',
    softBg: 'rgba(42, 107, 79, 0.10)',
    border: 'rgba(42, 107, 79, 0.26)',
  },
  external: {
    label: 'External & Simulated Rails',
    accent: '#52606D',
    softBg: 'rgba(82, 96, 109, 0.10)',
    border: 'rgba(82, 96, 109, 0.26)',
  },
};

export const ROOT_NODE_ID = 'storefront';

export const ARCHITECTURE_NODES: Record<string, ArchNodeDef> = {
  storefront: {
    id: 'storefront',
    layer: 'L0 · Entry',
    title: 'Shopper / Marketplace UI',
    subtitle: 'Order cancellation & entry point',
    category: 'frontend',
    icon: 'store',
    modulePath: 'examples/shopkart/src/app/page.tsx · packages/cli/index.js',
    childrenIds: ['cancel-proxy', 'embed-widget', 'dueback-portals'],
    overview:
      'Merchant storefront (e.g. ShopKart on port 3001) integrated via `dueback init`. When a shopper cancels an order, it initiates a Dueback case and embeds live cross-party status directly on the order card.',
    techStack: ['Next.js 16.5.1', 'React 19.3', 'Node CLI (dueback init)', 'Plain CSS'],
    protocols: ['HTTPS', 'POST /api/dueback/cancel', 'Iframe Embed'],
    dataFlowNotes: [
      'Double-click guard ensures clicking "Cancel order" twice never creates duplicate refunds.',
      'Mounts <DuebackStatus token={...} /> only when a signed session token is returned.',
    ],
  },

  'cancel-proxy': {
    id: 'cancel-proxy',
    layer: 'L1 · Integration',
    title: 'Store Cancel Proxy',
    subtitle: 'Merchant-side Next.js route',
    category: 'api',
    icon: 'chain',
    modulePath: 'examples/shopkart/src/app/api/dueback/cancel/route.ts',
    childrenIds: ['rest-gateway'],
    overview:
      'Server-side proxy route generated inside the merchant app by `dueback init`. Keeps `DUEBACK_SECRET` strictly on the server while registering the refund and minting a scoped embed token.',
    techStack: ['Next.js App Router', 'TypeScript 5', 'Node Fetch'],
    protocols: ['POST /api/dueback/cancel', 'Bearer Auth'],
    dataFlowNotes: [
      'Calls POST /api/v1/refunds then POST /api/v1/sessions sequentially.',
      'Returns { ok: false } gracefully if Dueback is unreachable so checkout never breaks.',
    ],
  },

  'embed-widget': {
    id: 'embed-widget',
    layer: 'L1 · Embed UI',
    title: 'Embed Status Card',
    subtitle: '3s polling iframe + UTR proof',
    category: 'frontend',
    icon: 'dossier',
    modulePath: 'src/app/embed/page.tsx · src/components/embed-client.tsx',
    childrenIds: ['auth-guard', 'rest-gateway'],
    overview:
      'Zero-chrome embeddable card (`/embed?token=...&accent=...`) framed inside the merchant store. Displays Order ID, INR amount, 3-tier verification status (No proof / Claimed / Proven), 4-step timeline, and SMS/UTR proof box.',
    techStack: ['React Server + Client', 'CSP frame-ancestors *', '3s Polling'],
    protocols: ['GET /api/v1/embed/status', 'POST /api/v1/embed/confirm'],
    dataFlowNotes: [
      'Polls every 3 seconds without reloading so seller UTR updates appear automatically.',
      'Honors custom merchant ?accent= hex parameter while enforcing strict verification colours.',
    ],
  },

  'dueback-portals': {
    id: 'dueback-portals',
    layer: 'L1 · Web Apps',
    title: 'Customer, Seller & Ops Consoles',
    subtitle: 'Full Dueback portals & story',
    category: 'frontend',
    icon: 'loupe',
    modulePath: 'src/app/page.tsx · customer/ · seller/ · console/',
    childrenIds: ['rest-gateway', 'vitest-suite'],
    overview:
      'Archival clearinghouse web surfaces: `/` (interactive 5-party story), `/customer` (live status & intake), `/seller` (UTR/RRN attachment), and `/console` (agent queue, 1-action escalations, operations metrics).',
    techStack: ['Next.js 16', 'Tailwind CSS v4', 'GSAP + Lenis', 'Custom 24×24 SVGs'],
    protocols: ['REST JSON', 'localStorage Sync', 'JSON Audit Export'],
    dataFlowNotes: [
      'Uses Instrument Serif, DM Sans, and JetBrains Mono with tabular numerals.',
      'Zero external icon libraries — all glyphs hand-drawn in src/components/icons.tsx.',
    ],
  },

  'rest-gateway': {
    id: 'rest-gateway',
    layer: 'L2 · API Gateway',
    title: 'Dueback v1 REST Gateway',
    subtitle: 'Idempotent endpoints & health',
    category: 'api',
    icon: 'chain',
    modulePath: 'src/app/api/v1/* · src/app/api/health/route.ts',
    childrenIds: ['zod-http', 'auth-guard'],
    overview:
      'Unified App Router API surface handling refund ingestion, session minting, embed polling/confirmation, seller updates, console escalations, and `/api/health` storage diagnostics.',
    techStack: ['Next.js Route Handlers', 'Turbopack', 'TypeScript 5'],
    protocols: ['REST / JSON', 'Cache-Control: no-store'],
    dataFlowNotes: [
      'Supports both legacy ShopKart endpoints (/api/v1/refunds, /sessions) and full v1/cases routes.',
      '/api/health reports "supabase: connected" or "memory fallback" with zero secret leakage.',
    ],
  },

  'zod-http': {
    id: 'zod-http',
    layer: 'L2 · Validation',
    title: 'Zod Schema & CORS Guard',
    subtitle: 'Payload contracts & origin check',
    category: 'api',
    icon: 'break',
    modulePath: 'src/server/schemas.ts · src/server/http.ts · next.config.ts',
    childrenIds: ['extraction-queue', 'rules-engine'],
    overview:
      'Enforces strict runtime validation on every API payload via Zod schemas, normalizes structured HTTP errors, and configures `ALLOWED_ORIGINS` CORS + `frame-ancestors *` CSP headers.',
    techStack: ['Zod v4', 'HTTP Error Mapper', 'Next.js Headers'],
    protocols: ['JSON Schema', 'CORS Preflight (OPTIONS)', 'CSP'],
    dataFlowNotes: [
      'Rejects malformed amounts, empty orderIds, or invalid break types with 400 before engine execution.',
      'Prevents clickjacking outside configured origins while allowing merchant storefront embeds.',
    ],
  },

  'auth-guard': {
    id: 'auth-guard',
    layer: 'L2 · Security',
    title: 'HMAC & JWT Auth Guard',
    subtitle: 'Bearer keys & 30m scoped tokens',
    category: 'api',
    icon: 'stamp',
    modulePath: 'src/server/auth.ts · src/server/case-service.ts',
    childrenIds: ['case-service'],
    overview:
      'Authenticates marketplace API keys (`DUEBACK_SECRET` / `DEMO_API_KEY`) via constant-time `timingSafeEqual`, console passwords (`x-console-password`), and 30-minute HMAC-SHA256 / `jose` HS256 embed tokens.',
    techStack: ['Node crypto (timingSafeEqual)', 'jose v6 (HS256)', 'SHA-256'],
    protocols: ['Authorization: Bearer', 'HS256 JWT', 'HMAC-SHA256'],
    dataFlowNotes: [
      'Embed tokens are scoped to a single orderId/caseId and expire automatically after 30 minutes.',
      'Zero secrets ever leave server-side routes or appear in client bundles.',
    ],
  },

  'extraction-queue': {
    id: 'extraction-queue',
    layer: 'L3 · Extraction',
    title: 'AI & Regex Extraction Layer',
    subtitle: 'SMS/UTR parsing & summaries only',
    category: 'engine',
    icon: 'loupe',
    modulePath: 'src/lib/dueback-engine.ts · src/server/ai/*',
    childrenIds: ['rules-engine'],
    overview:
      'Parses unstructured bank SMS and statement lines to extract INR amounts, 12–22 char UTR/RRN codes, and credit/debit direction, plus drafts plain-language summaries.',
    techStack: ['Deterministic Regex Parser', '@google/genai (Gemini)', 'Fixture Mode'],
    protocols: ['Async Extraction', 'Structured JSON'],
    dataFlowNotes: [
      'Strict AI boundary: extraction & summarisation only — an LLM never decides a financial outcome.',
      'Outputs candidate UTR, amount, and confidence score to the deterministic rules engine.',
    ],
  },

  'rules-engine': {
    id: 'rules-engine',
    layer: 'L3 · Core Logic',
    title: 'Deterministic Rules Engine',
    subtitle: '3 states, 4 breaks, strict matcher',
    category: 'engine',
    icon: 'break',
    modulePath: 'src/lib/dueback-engine.ts',
    childrenIds: ['case-service'],
    overview:
      'Pure, side-effect-free TypeScript engine. Enforces 3 separate states (`Initiated`, `Processed`, `Credited`), classifies the 4 breaks with versioned rule IDs (`RULE-PNC-04`, etc.), and runs strict UTR + amount verification.',
    techStack: ['Pure TypeScript', 'Versioned Policy Rules', 'RBI TAT Rules'],
    protocols: ['In-Process Pure Functions'],
    dataFlowNotes: [
      'Green "Proven: credit confirmed" requires: seller reference exists + customer UTR matches seller ref (ignoring case/spaces) + amount matches (or "Amount not checked").',
      'Ambiguous rules return unknown rather than inventing a statutory deadline.',
    ],
  },

  'case-service': {
    id: 'case-service',
    layer: 'L3 · Orchestration',
    title: 'Case State & Audit Service',
    subtitle: 'Idempotent upsert & version bump',
    category: 'engine',
    icon: 'verified',
    modulePath: 'src/server/case-service.ts · src/server/case-service.ts',
    childrenIds: ['repo-adapter', 'nch-escalation'],
    overview:
      'Coordinates case lifecycle transitions (`opened` → `awaiting_credit` → `resolved`), bumps optimistic `version` on every update, and emits append-only audit events with actor attribution.',
    techStack: ['TypeScript', 'Optimistic Concurrency', 'Simulated Clock'],
    protocols: ['Transactional State Machine'],
    dataFlowNotes: [
      'Uses deterministic case IDs ("case_" + orderId) and unique constraint (marketplace_id, order_id).',
      'Logs every transition (`cancelled`, `refund_initiated`, `reference_added`, `credit_confirmed`).',
    ],
  },

  'repo-adapter': {
    id: 'repo-adapter',
    layer: 'L4 · Persistence',
    title: 'Repository & Fallback Adapter',
    subtitle: 'Supabase primary + memory fallback',
    category: 'data',
    icon: 'chain',
    modulePath: 'src/server/repos/* · src/server/case-service.ts',
    childrenIds: ['supabase-db'],
    overview:
      'Clean storage abstraction that routes queries to Supabase Postgres when `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are configured, or falls back safely to an in-memory `Map` in local/test runs.',
    techStack: ['Repository Pattern', 'Node globalThis Cache', 'Zero-Crash Fallback'],
    protocols: ['Async Promises', 'Cache-Control: no-store'],
    dataFlowNotes: [
      'Prevents server crashes if database credentials are omitted during local development.',
      'Reports live connection mode via GET /api/health.',
    ],
  },

  'supabase-db': {
    id: 'supabase-db',
    layer: 'L4 · Database',
    title: 'Supabase Postgres + RLS',
    subtitle: 'marketplaces, cases, case_events',
    category: 'data',
    icon: 'bank',
    modulePath: 'supabase/schema.sql · scripts/seed.ts',
    childrenIds: ['payment-gateway', 'acquiring-bank', 'issuing-bank'],
    overview:
      'Managed Postgres database with Row-Level Security enabled on every table (`marketplaces`, `cases`, `case_events`, `orders`, `products`). Accessed strictly server-side using `SUPABASE_SERVICE_ROLE_KEY`.',
    techStack: ['Supabase Postgres', '@supabase/supabase-js v2', 'JSONB + Indexes', 'RLS'],
    protocols: ['HTTPS PostgREST', 'Service Role Bypass'],
    dataFlowNotes: [
      'cases table enforces unique(marketplace_id, order_id) and stores full refund + timeline in JSONB.',
      'case_events stores immutable audit rows with actor ("shopkart", "seller", "customer").',
    ],
  },

  'vitest-suite': {
    id: 'vitest-suite',
    layer: 'L4 · Verification',
    title: 'Vitest Contract & Engine Suite',
    subtitle: '32 automated engine & API tests',
    category: 'data',
    icon: 'verified',
    modulePath: 'src/lib/__tests__/*.test.ts',
    childrenIds: [],
    overview:
      'Automated test suite covering pure engine state transitions, UTR/amount matching edge cases, A0 API schema contracts, and A2 repository idempotency.',
    techStack: ['Vitest v4', 'TypeScript', 'Memory Repo Isolation'],
    protocols: ['npm test (vitest run)'],
    dataFlowNotes: [
      'Verifies all 32 assertions in <1s without requiring live external bank or DB credentials.',
      'Guards against regressions in break detection and strict credit confirmation.',
    ],
  },

  'payment-gateway': {
    id: 'payment-gateway',
    layer: 'L5 · Rail (Sim)',
    title: 'Payment Gateway Rail',
    subtitle: 'PayBridge / RazorRail (Simulated)',
    category: 'external',
    icon: 'chain',
    modulePath: 'src/lib/dueback-engine.ts (Simulated Feed)',
    childrenIds: [],
    overview:
      'Simulated payment aggregator rail tracking refund instructions (`RFND_*`) and T+2 (48h) settlement windows. Detects `Stuck settlement` breaks when batches stall.',
    techStack: ['Simulated Adapter', 'T+2 Window Rules'],
    protocols: ['Mock Webhooks', 'Settlement Batch IDs'],
    dataFlowNotes: [
      'Clearly labelled as simulated in every UI surface and audit export.',
      'Holds no real funds; provides rail-level settlement timestamps for break detection.',
    ],
  },

  'acquiring-bank': {
    id: 'acquiring-bank',
    layer: 'L5 · Rail (Sim)',
    title: 'Acquiring Bank Nodal Desk',
    subtitle: 'Indus / Coastal Bank (Simulated)',
    category: 'external',
    icon: 'bank',
    modulePath: 'src/lib/dueback-engine.ts (Simulated Feed)',
    childrenIds: [],
    overview:
      'Simulated merchant acquiring bank receiving settlement batches. Target of deadline-bound escalations when a refund is marked Paid (`RULE-PNC-04`) or duplicated (`RULE-DUP-01`).',
    techStack: ['Simulated Nodal Desk', '48h Statutory SLA'],
    protocols: ['Escalation Dossier', 'NPCI UTR Release'],
    dataFlowNotes: [
      'Receives structured escalation with order record, batch ID, and missing-credit proof.',
      'Triggers overdue flag if deadline expires without a valid 12–22 char UTR.',
    ],
  },

  'issuing-bank': {
    id: 'issuing-bank',
    layer: 'L5 · Rail (Sim)',
    title: 'Issuing Bank Ledger',
    subtitle: 'Deccan Citizen Bank (Simulated)',
    category: 'external',
    icon: 'bank',
    modulePath: 'src/lib/dueback-engine.ts (Simulated Feed)',
    childrenIds: [],
    overview:
      'Customer’s issuing bank ledger. Cases close (`resolved`) ONLY when a verified 12–22 character NPCI UTR/RRN matches both the seller reference and the refund amount.',
    techStack: ['Simulated Ledger', '12–22 Char UTR Check'],
    protocols: ['Bank SMS / Statement Proof', 'NPCI UTR/RRN'],
    dataFlowNotes: [
      'Knows nothing about the marketplace order — Dueback bridges that blind spot.',
      'Closes the case loop only on confirmed credit, never on "processed" claims.',
    ],
  },

  'nch-escalation': {
    id: 'nch-escalation',
    layer: 'L5 · Compliance',
    title: 'Audit Export & NCH Trail',
    subtitle: 'Immutable JSON trail & SLA log',
    category: 'external',
    icon: 'dossier',
    modulePath: 'src/app/console/page.tsx · exportAuditTrail()',
    childrenIds: [],
    overview:
      'Produces exportable, timestamped JSON audit dossiers containing every party claim, rule version, escalation notice, and confirmed credit — reducing repeat contacts and NCH escalations.',
    techStack: ['JSON Audit Export', 'Append-Only Event Log'],
    protocols: ['Downloadable JSON Dossier'],
    dataFlowNotes: [
      'Provides neutral, verifiable proof visible to marketplace, seller, and shopper.',
      'Tracks pilot metrics: resolution rate, median TTR, agent minutes, repeat contacts.',
    ],
  },
};

export const ARCHITECTURE_EDGES: ArchEdgeDef[] = [
  { id: 'e-store-proxy', source: 'storefront', target: 'cancel-proxy', label: 'Cancel Click' },
  { id: 'e-store-embed', source: 'storefront', target: 'embed-widget', label: 'Iframe' },
  { id: 'e-store-portals', source: 'storefront', target: 'dueback-portals', label: 'Support Link' },

  { id: 'e-proxy-gw', source: 'cancel-proxy', target: 'rest-gateway', label: 'Bearer + Order' },
  { id: 'e-embed-auth', source: 'embed-widget', target: 'auth-guard', label: '30m Token' },
  { id: 'e-embed-gw', source: 'embed-widget', target: 'rest-gateway', label: '3s Poll + UTR' },
  { id: 'e-portals-gw', source: 'dueback-portals', target: 'rest-gateway', label: 'Console / Seller' },
  { id: 'e-portals-test', source: 'dueback-portals', target: 'vitest-suite', label: 'Engine Logic' },

  { id: 'e-gw-zod', source: 'rest-gateway', target: 'zod-http', label: 'Validate' },
  { id: 'e-gw-auth', source: 'rest-gateway', target: 'auth-guard', label: 'Verify Key' },

  { id: 'e-zod-ext', source: 'zod-http', target: 'extraction-queue', label: 'Raw SMS' },
  { id: 'e-zod-rules', source: 'zod-http', target: 'rules-engine', label: 'Clean Payload' },
  { id: 'e-ext-rules', source: 'extraction-queue', target: 'rules-engine', label: 'Candidate UTR' },

  { id: 'e-auth-case', source: 'auth-guard', target: 'case-service', label: 'Scoped Context' },
  { id: 'e-rules-case', source: 'rules-engine', target: 'case-service', label: 'Verdict & Rule ID' },

  { id: 'e-case-repo', source: 'case-service', target: 'repo-adapter', label: 'Upsert + v++' },
  { id: 'e-case-nch', source: 'case-service', target: 'nch-escalation', label: 'Audit Trail' },
  { id: 'e-repo-supa', source: 'repo-adapter', target: 'supabase-db', label: 'Service Role' },

  { id: 'e-supa-pg', source: 'supabase-db', target: 'payment-gateway', label: 'T+2 Trace' },
  { id: 'e-supa-acq', source: 'supabase-db', target: 'acquiring-bank', label: '48h SLA' },
  { id: 'e-supa-iss', source: 'supabase-db', target: 'issuing-bank', label: 'UTR Credit' },
];

export const GUIDED_PRESETS = [
  {
    id: 'happy-path',
    label: 'Flow: Cancel → Embed → DB',
    expandedIds: ['storefront', 'cancel-proxy', 'embed-widget', 'rest-gateway', 'auth-guard', 'case-service', 'repo-adapter'],
  },
  {
    id: 'ai-boundary',
    label: 'Flow: AI & Rules Boundary',
    expandedIds: ['storefront', 'embed-widget', 'rest-gateway', 'zod-http', 'extraction-queue', 'rules-engine', 'case-service'],
  },
];

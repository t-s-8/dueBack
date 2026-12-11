-- Dueback Postgres / Supabase Schema
-- Run in Supabase SQL Editor. All access is server-side via SUPABASE_SERVICE_ROLE_KEY.

create table if not exists marketplaces (
  id text primary key,
  name text not null,
  api_key text not null unique,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists products (
  id text primary key,
  marketplace_id text not null references marketplaces(id) on delete cascade,
  seller_id text not null default '',
  title text not null,
  description text not null default '',
  category text not null default '',
  brand text not null default '',
  price_inr integer not null,
  image_urls text[] not null default '{}',
  attributes jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists orders (
  id text primary key,
  marketplace_id text not null references marketplaces(id) on delete cascade,
  customer_id text not null,
  seller_id text not null,
  product_id text not null,
  amount_inr integer not null,
  payment_method text not null,
  placed_at timestamptz not null,
  data jsonb not null default '{}'::jsonb
);

create table if not exists cases (
  id text primary key,
  marketplace_id text not null references marketplaces(id) on delete cascade,
  customer_id text not null,
  seller_id text not null,
  order_id text not null,
  status text not null,
  break_type text not null,
  deadline_at timestamptz,
  overdue boolean not null default false,
  version integer not null default 1,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cases_marketplace_order_unique unique (marketplace_id, order_id)
);

create table if not exists case_events (
  id text primary key,
  case_id text not null references cases(id) on delete cascade,
  marketplace_id text not null references marketplaces(id) on delete cascade,
  ts timestamptz not null default now(),
  actor text not null,
  action text not null,
  detail jsonb not null,
  rule_id text
);

create index if not exists idx_cases_marketplace_status_deadline
  on cases (marketplace_id, status, deadline_at);

create index if not exists idx_cases_customer_id
  on cases (customer_id);

create index if not exists idx_cases_seller_id
  on cases (seller_id);

create index if not exists idx_case_events_case_ts
  on case_events (case_id, ts);

create index if not exists idx_products_marketplace_id
  on products (marketplace_id);

-- Row-Level Security enabled on every table with no public policies.
-- Server routes authenticate with SUPABASE_SERVICE_ROLE_KEY which bypasses RLS.
alter table marketplaces enable row level security;
alter table products enable row level security;
alter table orders enable row level security;
alter table cases enable row level security;
alter table case_events enable row level security;

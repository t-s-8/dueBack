import { createClient } from '@supabase/supabase-js';
import type { Case, CaseEvent, Order, Product } from '@/lib/api-types';
import {
  ConflictError,
  NotFoundError,
  type CaseFilters,
  type CaseRepo,
  type EventRepo,
  type MarketplaceConfig,
  type MarketplaceRecord,
  type MarketplaceRepo,
  type OrderRepo,
  type ProductRepo,
  type RepoBundle,
} from './types';

interface MarketplaceRow {
  id: string;
  name: string;
  api_key: string;
  config: MarketplaceConfig | null;
}

interface ProductRow {
  id: string;
  marketplace_id: string;
  seller_id: string;
  title: string;
  description: string;
  category: string;
  brand: string;
  price_inr: number;
  image_urls: string[];
  attributes: Record<string, string | number | boolean>;
}

interface OrderRow {
  id: string;
  marketplace_id: string;
  customer_id: string;
  seller_id: string;
  product_id: string;
  amount_inr: number;
  payment_method: Order['paymentMethod'];
  placed_at: string;
  data: Partial<Order> | null;
}

interface CaseRow {
  id: string;
  marketplace_id: string;
  customer_id: string;
  seller_id: string;
  order_id: string;
  status: Case['status'];
  break_type: Case['ruleMatch']['breakType'];
  deadline_at: string | null;
  overdue: boolean;
  version: number;
  data: Case;
  created_at: string;
  updated_at: string;
}

interface CaseEventRow {
  id: string;
  case_id: string;
  marketplace_id: string;
  ts: string;
  actor: CaseEvent['actor'];
  action: string;
  detail: {
    text: string;
    seq?: number;
    timestampLabel?: string;
    metadata?: Record<string, unknown>;
  };
  rule_id: string | null;
}

function mapProductRow(row: ProductRow): Product {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    brand: row.brand,
    priceInr: row.price_inr,
    imageUrls: row.image_urls ?? [],
    attributes: row.attributes ?? {},
  };
}

function mapMarketplaceRow(row: MarketplaceRow): MarketplaceRecord {
  return {
    id: row.id,
    name: row.name,
    apiKey: row.api_key,
    config: row.config ?? {},
  };
}

export function createSupabaseRepos(url: string, serviceRoleKey: string): RepoBundle {
  const client = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const marketplaces: MarketplaceRepo = {
    async findByApiKey(apiKey) {
      const { data, error } = await client
        .from('marketplaces')
        .select('id, name, api_key, config')
        .eq('api_key', apiKey)
        .maybeSingle();

      if (error) throw new Error(`Supabase marketplaces.findByApiKey failed: ${error.message}`);
      return data ? mapMarketplaceRow(data as MarketplaceRow) : null;
    },
    async findById(id) {
      const { data, error } = await client
        .from('marketplaces')
        .select('id, name, api_key, config')
        .eq('id', id)
        .maybeSingle();

      if (error) throw new Error(`Supabase marketplaces.findById failed: ${error.message}`);
      return data ? mapMarketplaceRow(data as MarketplaceRow) : null;
    },
    async upsert(marketplace) {
      const { data, error } = await client
        .from('marketplaces')
        .upsert(
          {
            id: marketplace.id,
            name: marketplace.name,
            api_key: marketplace.apiKey,
            config: marketplace.config,
          },
          { onConflict: 'id' }
        )
        .select('id, name, api_key, config')
        .single();

      if (error) throw new Error(`Supabase marketplaces.upsert failed: ${error.message}`);
      return mapMarketplaceRow(data as MarketplaceRow);
    },
    async updateConfig(id, config) {
      const existing = await marketplaces.findById(id);
      if (!existing) throw new NotFoundError(`Marketplace ${id} not found.`);
      const merged: MarketplaceConfig = { ...existing.config, ...config };
      const { data, error } = await client
        .from('marketplaces')
        .update({ config: merged })
        .eq('id', id)
        .select('id, name, api_key, config')
        .single();

      if (error) throw new Error(`Supabase marketplaces.updateConfig failed: ${error.message}`);
      return mapMarketplaceRow(data as MarketplaceRow);
    },
  };

  const products: ProductRepo = {
    async upsertMany(marketplaceId, items, sellerId = '') {
      if (!items.length) return [];
      const rows = items.map((p) => ({
        id: p.id,
        marketplace_id: marketplaceId,
        seller_id: sellerId,
        title: p.title,
        description: p.description,
        category: p.category,
        brand: p.brand,
        price_inr: Math.round(p.priceInr),
        image_urls: p.imageUrls,
        attributes: p.attributes,
        updated_at: new Date().toISOString(),
      }));

      const { data, error } = await client
        .from('products')
        .upsert(rows, { onConflict: 'id' })
        .select('id, marketplace_id, seller_id, title, description, category, brand, price_inr, image_urls, attributes');

      if (error) throw new Error(`Supabase products.upsertMany failed: ${error.message}`);
      return ((data ?? []) as ProductRow[]).map(mapProductRow);
    },
    async findById(marketplaceId, productId) {
      const { data, error } = await client
        .from('products')
        .select('id, marketplace_id, seller_id, title, description, category, brand, price_inr, image_urls, attributes')
        .eq('marketplace_id', marketplaceId)
        .eq('id', productId)
        .maybeSingle();

      if (error) throw new Error(`Supabase products.findById failed: ${error.message}`);
      return data ? mapProductRow(data as ProductRow) : null;
    },
    async listByMarketplace(marketplaceId) {
      const { data, error } = await client
        .from('products')
        .select('id, marketplace_id, seller_id, title, description, category, brand, price_inr, image_urls, attributes')
        .eq('marketplace_id', marketplaceId);

      if (error) throw new Error(`Supabase products.listByMarketplace failed: ${error.message}`);
      return ((data ?? []) as ProductRow[]).map(mapProductRow);
    },
  };

  const orders: OrderRepo = {
    async upsert(order) {
      const { data, error } = await client
        .from('orders')
        .upsert(
          {
            id: order.id,
            marketplace_id: order.marketplaceId,
            customer_id: order.customerId,
            seller_id: order.sellerId,
            product_id: order.productId,
            amount_inr: Math.round(order.amountInr),
            payment_method: order.paymentMethod,
            placed_at: order.placedAt,
            data: order,
          },
          { onConflict: 'id' }
        )
        .select('id, marketplace_id, customer_id, seller_id, product_id, amount_inr, payment_method, placed_at, data')
        .single();

      if (error) throw new Error(`Supabase orders.upsert failed: ${error.message}`);
      const row = data as OrderRow;
      return (row.data as Order) ?? order;
    },
    async upsertMany(items) {
      if (!items.length) return [];
      const rows = items.map((order) => ({
        id: order.id,
        marketplace_id: order.marketplaceId,
        customer_id: order.customerId,
        seller_id: order.sellerId,
        product_id: order.productId,
        amount_inr: Math.round(order.amountInr),
        payment_method: order.paymentMethod,
        placed_at: order.placedAt,
        data: order,
      }));
      const { data, error } = await client
        .from('orders')
        .upsert(rows, { onConflict: 'id' })
        .select('data');
      if (error) throw new Error(`Supabase orders.upsertMany failed: ${error.message}`);
      return ((data ?? []) as { data: Order }[]).map((r) => r.data);
    },
    async findById(marketplaceId, orderId) {
      const { data, error } = await client
        .from('orders')
        .select('id, marketplace_id, customer_id, seller_id, product_id, amount_inr, payment_method, placed_at, data')
        .eq('marketplace_id', marketplaceId)
        .eq('id', orderId)
        .maybeSingle();

      if (error) throw new Error(`Supabase orders.findById failed: ${error.message}`);
      if (!data) return null;
      const row = data as OrderRow;
      return (row.data as Order) ?? null;
    },
    async listByMarketplace(marketplaceId) {
      const { data, error } = await client
        .from('orders')
        .select('data')
        .eq('marketplace_id', marketplaceId);

      if (error) throw new Error(`Supabase orders.listByMarketplace failed: ${error.message}`);
      return ((data ?? []) as { data: Order }[]).map((r) => r.data);
    },
  };

  const cases: CaseRepo = {
    async findById(marketplaceId, caseId) {
      const { data, error } = await client
        .from('cases')
        .select('data')
        .eq('marketplace_id', marketplaceId)
        .eq('id', caseId)
        .maybeSingle();

      if (error) throw new Error(`Supabase cases.findById failed: ${error.message}`);
      return data ? (data as { data: Case }).data : null;
    },
    async findByOrderId(marketplaceId, orderId) {
      const { data, error } = await client
        .from('cases')
        .select('data')
        .eq('marketplace_id', marketplaceId)
        .eq('order_id', orderId.trim().toUpperCase())
        .maybeSingle();

      if (error) throw new Error(`Supabase cases.findByOrderId failed: ${error.message}`);
      return data ? (data as { data: Case }).data : null;
    },
    async list(filters: CaseFilters) {
      let query = client
        .from('cases')
        .select('data')
        .eq('marketplace_id', filters.marketplaceId);

      if (filters.status) query = query.eq('status', filters.status);
      if (filters.customerId) query = query.eq('customer_id', filters.customerId);
      if (filters.sellerId) query = query.eq('seller_id', filters.sellerId);
      if (filters.since) query = query.gte('updated_at', filters.since);

      if (filters.filter === 'stuck') {
        query = query
          .neq('status', 'resolved')
          .neq('status', 'closed_unresolved')
          .neq('break_type', 'none');
      } else if (filters.filter === 'overdue') {
        query = query
          .eq('overdue', true)
          .neq('status', 'resolved')
          .neq('status', 'closed_unresolved');
      } else if (filters.filter === 'resolved') {
        query = query.eq('status', 'resolved');
      }

      const { data, error } = await query.order('updated_at', { ascending: false });
      if (error) throw new Error(`Supabase cases.list failed: ${error.message}`);
      return ((data ?? []) as { data: Case }[]).map((r) => r.data);
    },
    async createIdempotent(c) {
      const existing = await cases.findByOrderId(c.marketplaceId, c.orderId);
      if (existing) {
        return { case: existing, created: false };
      }

      const row: CaseRow = {
        id: c.id,
        marketplace_id: c.marketplaceId,
        customer_id: c.customerId,
        seller_id: c.sellerId,
        order_id: c.orderId,
        status: c.status,
        break_type: c.ruleMatch.breakType,
        deadline_at: c.deadlineAt,
        overdue: c.overdue,
        version: c.version,
        data: c,
        created_at: c.createdAt,
        updated_at: c.updatedAt,
      };

      const { data, error } = await client
        .from('cases')
        .insert(row)
        .select('data')
        .single();

      if (error) {
        if (error.code === '23505') {
          const replay = await cases.findByOrderId(c.marketplaceId, c.orderId);
          if (replay) return { case: replay, created: false };
        }
        throw new Error(`Supabase cases.createIdempotent failed: ${error.message}`);
      }

      return { case: (data as { data: Case }).data, created: true };
    },
    async upsertMany(items) {
      if (!items.length) return;
      const rows: CaseRow[] = items.map((c) => ({
        id: c.id,
        marketplace_id: c.marketplaceId,
        customer_id: c.customerId,
        seller_id: c.sellerId,
        order_id: c.orderId,
        status: c.status,
        break_type: c.ruleMatch.breakType,
        deadline_at: c.deadlineAt,
        overdue: c.overdue,
        version: c.version,
        data: c,
        created_at: c.createdAt,
        updated_at: c.updatedAt,
      }));
      const { error } = await client
        .from('cases')
        .upsert(rows, { onConflict: 'marketplace_id,order_id' });
      if (error) throw new Error(`Supabase cases.upsertMany failed: ${error.message}`);
    },
    async saveWithVersion(c, expectedVersion) {
      const { data, error } = await client
        .from('cases')
        .update({
          status: c.status,
          break_type: c.ruleMatch.breakType,
          deadline_at: c.deadlineAt,
          overdue: c.overdue,
          version: c.version,
          data: c,
          updated_at: c.updatedAt,
        })
        .eq('marketplace_id', c.marketplaceId)
        .eq('id', c.id)
        .eq('version', expectedVersion)
        .select('data')
        .maybeSingle();

      if (error) throw new Error(`Supabase cases.saveWithVersion failed: ${error.message}`);
      if (!data) {
        const exists = await cases.findById(c.marketplaceId, c.id);
        if (!exists) throw new NotFoundError(`Case ${c.id} not found.`);
        throw new ConflictError(
          `Version conflict on case ${c.id}: expected ${expectedVersion}, actual ${exists.version}.`
        );
      }

      return (data as { data: Case }).data;
    },
    async deleteByMarketplace(marketplaceId) {
      const { data, error } = await client
        .from('cases')
        .delete()
        .eq('marketplace_id', marketplaceId)
        .select('id');

      if (error) throw new Error(`Supabase cases.deleteByMarketplace failed: ${error.message}`);
      return (data ?? []).length;
    },
  };

  const events: EventRepo = {
    async append(newEvents, marketplaceId) {
      if (!newEvents.length) return;
      const deduped = new Map<string, CaseEventRow>();
      for (const ev of newEvents) {
        deduped.set(ev.id, {
          id: ev.id,
          case_id: ev.caseId,
          marketplace_id: marketplaceId,
          ts: new Date().toISOString(),
          actor: ev.actor,
          action: ev.action,
          detail: {
            text: ev.detail,
            ...(ev.seq !== undefined ? { seq: ev.seq } : {}),
            timestampLabel: ev.timestamp,
            ...(ev.metadata ? { metadata: ev.metadata } : {}),
          },
          rule_id: ev.ruleId ?? null,
        });
      }

      const { error } = await client
        .from('case_events')
        .upsert(Array.from(deduped.values()), { onConflict: 'id' });
      if (error) throw new Error(`Supabase case_events.append failed: ${error.message}`);
    },
    async listByCase(marketplaceId, caseId) {
      const { data, error } = await client
        .from('case_events')
        .select('id, case_id, marketplace_id, ts, actor, action, detail, rule_id')
        .eq('marketplace_id', marketplaceId)
        .eq('case_id', caseId)
        .order('ts', { ascending: true });

      if (error) throw new Error(`Supabase case_events.listByCase failed: ${error.message}`);
      return ((data ?? []) as CaseEventRow[]).map((row) => ({
        id: row.id,
        caseId: row.case_id,
        seq: row.detail?.seq,
        timestamp: row.detail?.timestampLabel ?? row.ts,
        actor: row.actor,
        action: row.action,
        detail: row.detail?.text ?? '',
        ...(row.rule_id ? { ruleId: row.rule_id } : {}),
        ...(row.detail?.metadata ? { metadata: row.detail.metadata } : {}),
      }));
    },
  };

  return {
    mode: 'supabase',
    marketplaces,
    products,
    orders,
    cases,
    events,
  };
}

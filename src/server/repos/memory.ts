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

export const DEFAULT_MARKETPLACE_ID = 'MKT-BAZAARNORTH';

interface MemoryStoreState {
  marketplaces: Map<string, MarketplaceRecord>;
  products: Map<string, Product & { marketplaceId: string }>;
  orders: Map<string, Order>;
  cases: Map<string, Case>;
  events: Map<string, CaseEvent[]>;
}

function createEmptyState(): MemoryStoreState {
  const marketplaces = new Map<string, MarketplaceRecord>();
  const envKey = process.env.DEMO_API_KEY || process.env.REFUNDOS_SECRET || 'demo-dueback-key';
  marketplaces.set(DEFAULT_MARKETPLACE_ID, {
    id: DEFAULT_MARKETPLACE_ID,
    name: 'BazaarNorth.example',
    apiKey: envKey,
    config: { clockOffsetHours: 0 },
  });
  return {
    marketplaces,
    products: new Map(),
    orders: new Map(),
    cases: new Map(),
    events: new Map(),
  };
}

function compositeKey(marketplaceId: string, id: string): string {
  return `${marketplaceId}::${id}`;
}

function clone<T>(val: T): T {
  return structuredClone(val);
}

export function createMemoryRepos(): RepoBundle {
  const state = createEmptyState();

  const marketplaces: MarketplaceRepo = {
    async findByApiKey(apiKey) {
      for (const m of state.marketplaces.values()) {
        if (m.apiKey === apiKey) return clone(m);
      }
      const fallbackKeys = [process.env.DEMO_API_KEY, process.env.REFUNDOS_SECRET].filter(
        (k): k is string => Boolean(k && k.trim())
      );
      if (fallbackKeys.includes(apiKey)) {
        const existing = state.marketplaces.get(DEFAULT_MARKETPLACE_ID);
        if (existing) return clone(existing);
      }
      return null;
    },
    async findById(id) {
      const m = state.marketplaces.get(id);
      return m ? clone(m) : null;
    },
    async upsert(marketplace) {
      state.marketplaces.set(marketplace.id, clone(marketplace));
      return clone(marketplace);
    },
    async updateConfig(id, config: MarketplaceConfig) {
      const existing = state.marketplaces.get(id);
      if (!existing) throw new NotFoundError(`Marketplace ${id} not found.`);
      const updated: MarketplaceRecord = {
        ...existing,
        config: { ...existing.config, ...config },
      };
      state.marketplaces.set(id, updated);
      return clone(updated);
    },
  };

  const products: ProductRepo = {
    async upsertMany(marketplaceId, items) {
      const out: Product[] = [];
      for (const item of items) {
        const stored = { ...clone(item), marketplaceId };
        state.products.set(compositeKey(marketplaceId, item.id), stored);
        out.push(clone(item));
      }
      return out;
    },
    async findById(marketplaceId, productId) {
      const found = state.products.get(compositeKey(marketplaceId, productId));
      if (!found) return null;
      const copy = clone(found);
      delete (copy as { marketplaceId?: string }).marketplaceId;
      return copy;
    },
    async listByMarketplace(marketplaceId) {
      const list: Product[] = [];
      for (const item of state.products.values()) {
        if (item.marketplaceId === marketplaceId) {
          const copy = clone(item);
          delete (copy as { marketplaceId?: string }).marketplaceId;
          list.push(copy);
        }
      }
      return list;
    },
  };

  const orders: OrderRepo = {
    async upsert(order) {
      const copy = clone(order);
      state.orders.set(compositeKey(order.marketplaceId, order.id), copy);
      return clone(copy);
    },
    async upsertMany(items) {
      const out: Order[] = [];
      for (const item of items) {
        const copy = clone(item);
        state.orders.set(compositeKey(item.marketplaceId, item.id), copy);
        out.push(clone(copy));
      }
      return out;
    },
    async findById(marketplaceId, orderId) {
      const found = state.orders.get(compositeKey(marketplaceId, orderId));
      return found ? clone(found) : null;
    },
    async listByMarketplace(marketplaceId) {
      const out: Order[] = [];
      for (const o of state.orders.values()) {
        if (o.marketplaceId === marketplaceId) out.push(clone(o));
      }
      return out;
    },
  };

  const cases: CaseRepo = {
    async findById(marketplaceId, caseId) {
      const found = state.cases.get(compositeKey(marketplaceId, caseId));
      return found ? clone(found) : null;
    },
    async findByOrderId(marketplaceId, orderId) {
      const targetOrder = orderId.trim().toUpperCase();
      for (const c of state.cases.values()) {
        if (c.marketplaceId === marketplaceId && c.orderId.toUpperCase() === targetOrder) {
          return clone(c);
        }
      }
      return null;
    },
    async list(filters: CaseFilters) {
      const items: Case[] = [];
      for (const c of state.cases.values()) {
        if (c.marketplaceId !== filters.marketplaceId) continue;
        if (filters.status && c.status !== filters.status) continue;
        if (filters.customerId && c.customerId !== filters.customerId) continue;
        if (filters.sellerId && c.sellerId !== filters.sellerId) continue;
        if (filters.since && Date.parse(c.updatedAt) < Date.parse(filters.since)) continue;
        if (filters.filter === 'stuck') {
          if (c.status === 'resolved' || c.status === 'closed_unresolved' || c.ruleMatch.breakType === 'none') {
            continue;
          }
        } else if (filters.filter === 'overdue') {
          if (!c.overdue || c.status === 'resolved' || c.status === 'closed_unresolved') {
            continue;
          }
        } else if (filters.filter === 'resolved') {
          if (c.status !== 'resolved') continue;
        }
        items.push(clone(c));
      }
      return items.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    },
    async createIdempotent(c) {
      const existing = await cases.findByOrderId(c.marketplaceId, c.orderId);
      if (existing) {
        return { case: existing, created: false };
      }
      const copy = clone(c);
      state.cases.set(compositeKey(c.marketplaceId, c.id), copy);
      return { case: clone(copy), created: true };
    },
    async upsertMany(items) {
      for (const c of items) {
        state.cases.set(compositeKey(c.marketplaceId, c.id), clone(c));
      }
    },
    async saveWithVersion(c, expectedVersion) {
      const key = compositeKey(c.marketplaceId, c.id);
      const existing = state.cases.get(key);
      if (!existing) {
        throw new NotFoundError(`Case ${c.id} not found.`);
      }
      if (existing.version !== expectedVersion) {
        throw new ConflictError(
          `Version conflict on case ${c.id}: expected ${expectedVersion}, actual ${existing.version}.`
        );
      }
      const copy = clone(c);
      state.cases.set(key, copy);
      return clone(copy);
    },
    async deleteByMarketplace(marketplaceId) {
      let deleted = 0;
      for (const [key, c] of state.cases.entries()) {
        if (c.marketplaceId === marketplaceId) {
          state.cases.delete(key);
          state.events.delete(key);
          deleted += 1;
        }
      }
      return deleted;
    },
  };

  const events: EventRepo = {
    async append(newEvents, marketplaceId) {
      if (!newEvents.length) return;
      for (const ev of newEvents) {
        const key = compositeKey(marketplaceId, ev.caseId);
        const list = state.events.get(key) ?? [];
        if (!list.some((existing) => existing.id === ev.id)) {
          list.push(clone(ev));
          state.events.set(key, list);
        }
      }
    },
    async listByCase(marketplaceId, caseId) {
      return clone(state.events.get(compositeKey(marketplaceId, caseId)) ?? []);
    },
  };

  return {
    mode: 'memory',
    marketplaces,
    products,
    orders,
    cases,
    events,
  };
}

const globalForRepos = globalThis as unknown as {
  __duebackMemoryRepos?: RepoBundle;
};

export function getSingletonMemoryRepos(): RepoBundle {
  if (!globalForRepos.__duebackMemoryRepos) {
    globalForRepos.__duebackMemoryRepos = createMemoryRepos();
  }
  return globalForRepos.__duebackMemoryRepos;
}

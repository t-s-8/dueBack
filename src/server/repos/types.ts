import type {
  Case,
  CaseEvent,
  CaseStatus,
  ConsoleCasesFilter,
  Order,
  Product,
} from '@/lib/api-types';

export interface MarketplaceConfig {
  clockOffsetHours?: number;
  [key: string]: unknown;
}

export interface MarketplaceRecord {
  id: string;
  name: string;
  apiKey: string;
  config: MarketplaceConfig;
}

export interface CaseFilters {
  marketplaceId: string;
  status?: CaseStatus;
  customerId?: string;
  sellerId?: string;
  since?: string;
  filter?: ConsoleCasesFilter;
}

export class ConfigMissingError extends Error {
  readonly code = 'config_missing';
  readonly status = 503;
  constructor(message: string) {
    super(message);
    this.name = 'ConfigMissingError';
  }
}

export class ConflictError extends Error {
  readonly code = 'conflict';
  readonly status = 409;
  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}

export class NotFoundError extends Error {
  readonly code = 'not_found';
  readonly status = 404;
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

export interface MarketplaceRepo {
  findByApiKey(apiKey: string): Promise<MarketplaceRecord | null>;
  findById(id: string): Promise<MarketplaceRecord | null>;
  upsert(marketplace: MarketplaceRecord): Promise<MarketplaceRecord>;
  updateConfig(id: string, config: MarketplaceConfig): Promise<MarketplaceRecord>;
}

export interface ProductRepo {
  upsertMany(marketplaceId: string, products: Product[], sellerId?: string): Promise<Product[]>;
  findById(marketplaceId: string, productId: string): Promise<Product | null>;
  listByMarketplace(marketplaceId: string): Promise<Product[]>;
}

export interface OrderRepo {
  upsert(order: Order): Promise<Order>;
  upsertMany?(orders: Order[]): Promise<Order[]>;
  findById(marketplaceId: string, orderId: string): Promise<Order | null>;
  listByMarketplace(marketplaceId: string): Promise<Order[]>;
}

export interface CaseRepo {
  findById(marketplaceId: string, caseId: string): Promise<Case | null>;
  findByOrderId(marketplaceId: string, orderId: string): Promise<Case | null>;
  list(filters: CaseFilters): Promise<Case[]>;
  createIdempotent(c: Case): Promise<{ case: Case; created: boolean }>;
  upsertMany?(cases: Case[]): Promise<void>;
  saveWithVersion(c: Case, expectedVersion: number): Promise<Case>;
  deleteByMarketplace(marketplaceId: string): Promise<number>;
}

export interface EventRepo {
  append(events: CaseEvent[], marketplaceId: string): Promise<void>;
  listByCase(marketplaceId: string, caseId: string): Promise<CaseEvent[]>;
}

export interface RepoBundle {
  mode: 'supabase' | 'memory';
  marketplaces: MarketplaceRepo;
  products: ProductRepo;
  orders: OrderRepo;
  cases: CaseRepo;
  events: EventRepo;
}

import type { Case, Order, Product } from '../../lib/api-types';
import {
  applyEvidence,
  createCase,
  createInitialCases,
  escalate,
  toCase,
  type BreakType,
  type CounterpartiesInput,
} from '../../lib/dueback-engine';
import type { MarketplaceRecord, RepoBundle } from '../repos/types';

const DAY_MS = 24 * 60 * 60 * 1000;

interface SeedCustomerSpec {
  id: string;
  name: string;
  orders: number;
}

interface SeedSellerSpec {
  id: string;
  name: string;
  category: string;
  orders: number;
}

export const SEED_CUSTOMERS: SeedCustomerSpec[] = [
  { id: 'CUST-1001', name: 'Ananya Deshmukh', orders: 18 },
  { id: 'CUST-1002', name: 'Rohan Kulkarni', orders: 16 },
  { id: 'CUST-1003', name: 'Siddharth Verma', orders: 20 },
  { id: 'CUST-1004', name: 'Meera Nair', orders: 17 },
  { id: 'CUST-1005', name: 'Vikramaditya Rao', orders: 16 },
  { id: 'CUST-1006', name: 'Kabir Malhotra', orders: 14 }, // REVIEW_REQUIRED #1
  { id: 'CUST-1007', name: 'Neha Singhania', orders: 12 }, // REVIEW_REQUIRED #2
  { id: 'CUST-1008', name: 'Arjun Chatterjee', orders: 10 }, // WATCH
  { id: 'CUST-1009', name: 'Priya Iyer', orders: 22 },
  { id: 'CUST-1010', name: 'Ritu Sharma', orders: 18 },
  { id: 'CUST-1011', name: 'Devika Menon', orders: 16 },
  { id: 'CUST-1012', name: 'Aditya Joshi', orders: 19 },
  { id: 'CUST-1013', name: 'Tanvi Kapoor', orders: 17 },
  { id: 'CUST-1014', name: 'Karan Bedi', orders: 3 }, // INSUFFICIENT_HISTORY
  { id: 'CUST-1015', name: 'Zoya Khan', orders: 2 }, // INSUFFICIENT_HISTORY
]; // Sum = 220

export const SEED_SELLERS: SeedSellerSpec[] = [
  { id: 'SELL-201', name: 'Kaveri Studio.example', category: 'Electronics', orders: 32 },
  { id: 'SELL-202', name: 'Veda Peripherals.example', category: 'Electronics', orders: 22 }, // REVIEW_REQUIRED #1 (SLA + mismatches)
  { id: 'SELL-203', name: 'LoomHouse.example', category: 'Home Textiles', orders: 36 },
  { id: 'SELL-204', name: 'Kiln & Clay.example', category: 'Kitchenware', orders: 30 },
  { id: 'SELL-205', name: 'Nova Gadgetry.example', category: 'Home Textiles', orders: 22 }, // REVIEW_REQUIRED #2 (high not_as_described)
  { id: 'SELL-206', name: 'Acoustics Lab.example', category: 'Electronics', orders: 32 },
  { id: 'SELL-207', name: 'Banyan Living.example', category: 'Home Textiles', orders: 34 },
  { id: 'SELL-208', name: 'Kanso Home.example', category: 'Kitchenware', orders: 12 }, // INSUFFICIENT_HISTORY (<20)
]; // Sum = 220

function makeCounterparties(marketplaceName: string, sellerName: string): CounterpartiesInput {
  return {
    marketplace: { name: marketplaceName, isSimulated: false },
    seller: { name: sellerName, isSimulated: false },
    gateway: { name: 'PayBridge Rail (Simulated)', isSimulated: true },
    acquiringBank: { name: 'Indus Merchant Bank (Simulated)', isSimulated: true },
    issuingBank: { name: 'Deccan Citizen Bank (Simulated)', isSimulated: true },
  };
}

export interface TrustSeedPayload {
  products: Product[];
  orders: Order[];
  cases: Case[];
}

export function buildTrustSeedData(
  marketplaceId = 'bazaarnorth',
  marketplaceName = 'BazaarNorth',
  now: Date = new Date()
): TrustSeedPayload {
  const products: Product[] = SEED_SELLERS.map((s, idx) => ({
    id: `PROD-${s.id}`,
    title: `${s.category} Signature Item ${idx + 1}`,
    description: `Catalog item sold by ${s.name} in ${s.category}.`,
    category: s.category,
    brand: s.name.replace('.example', ''),
    priceInr: idx === 1 || idx === 4 ? 6499 : 2999,
    imageUrls: [],
    attributes: { category: s.category, sellerId: s.id },
  }));

  const customerRemaining = new Map(SEED_CUSTOMERS.map((c) => [c.id, c.orders]));
  const sellerRemaining = new Map(SEED_SELLERS.map((s) => [s.id, s.orders]));

  const orders: Order[] = [];
  const cases: Case[] = [];

  const reserveOrder = (
    orderId: string,
    customerId: string,
    sellerId: string,
    ageDays: number,
    amountInr: number,
    itemName?: string,
    paymentMethod: Order['paymentMethod'] = 'upi',
    status: Order['status'] = 'refund_initiated'
  ): Order => {
    const cust = SEED_CUSTOMERS.find((c) => c.id === customerId)!;
    const sell = SEED_SELLERS.find((s) => s.id === sellerId)!;
    customerRemaining.set(cust.id, (customerRemaining.get(cust.id) ?? 1) - 1);
    sellerRemaining.set(sell.id, (sellerRemaining.get(sell.id) ?? 1) - 1);
    const order: Order = {
      id: orderId,
      marketplaceId,
      customerId: cust.id,
      customerName: cust.name,
      sellerId: sell.id,
      sellerName: sell.name,
      productId: `PROD-${sell.id}`,
      itemName: itemName ?? `${sell.category} Order ${orderId}`,
      amountInr,
      paymentMethod,
      status,
      placedAt: new Date(now.getTime() - ageDays * DAY_MS).toISOString(),
    };
    orders.push(order);
    return order;
  };

  // 1) Reserve orders and build the 5 existing flagship demo cases
  const demoSpecs = [
    { customerId: 'CUST-1001', sellerId: 'SELL-201', reason: 'not_received' as const, phase: 'refund' as const, method: 'upi' as const },
    { customerId: 'CUST-1002', sellerId: 'SELL-202', reason: 'defective' as const, phase: 'return' as const, method: 'card' as const },
    { customerId: 'CUST-1004', sellerId: 'SELL-204', reason: 'not_received' as const, phase: 'refund' as const, method: 'upi' as const },
    { customerId: 'CUST-1005', sellerId: 'SELL-206', reason: 'not_received' as const, phase: 'refund' as const, method: 'upi' as const },
    { customerId: 'CUST-1003', sellerId: 'SELL-203', reason: 'wrong_item' as const, phase: 'refund' as const, method: 'netbanking' as const },
  ];

  const demoDefaults = createInitialCases();
  demoDefaults.forEach((raw, idx) => {
    const spec = demoSpecs[idx];
    const order = reserveOrder(
      raw.orderId,
      spec.customerId,
      spec.sellerId,
      3 + idx,
      raw.amountInr,
      raw.itemName,
      spec.method,
      'refund_initiated'
    );
    const base = toCase(raw, now);
    const createdAt = new Date(now.getTime() - (3 + idx) * DAY_MS).toISOString();
    cases.push({
      ...base,
      marketplaceId,
      customerId: order.customerId,
      customerName: order.customerName,
      sellerId: order.sellerId,
      sellerName: order.sellerName,
      productId: order.productId,
      paymentMethod: spec.method,
      reasonCode: spec.reason,
      phase: spec.phase,
      createdAt,
      updatedAt: now.toISOString(),
      eventLog: base.eventLog.map((e) => ({ ...e, caseId: base.id })),
    });
  });

  // 2) Add 55 synthetic cases (total = 60) with exact order allocation
  let seqCase = 100;
  const addCaseWithOrder = (opts: {
    customerId: string;
    sellerId: string;
    ageDays: number;
    amountInr: number;
    reasonCode: Case['reasonCode'];
    breakType: BreakType | 'none';
    mismatch?: boolean;
    overdue?: boolean;
  }) => {
    seqCase += 1;
    const order = reserveOrder(
      `ORD-CASE-${seqCase}`,
      opts.customerId,
      opts.sellerId,
      opts.ageDays,
      opts.amountInr
    );
    const caseTime = new Date(now.getTime() - opts.ageDays * DAY_MS);
    let built = createCase(
      {
        id: `RF-2026-S${seqCase}`,
        orderId: order.id,
        marketplaceId,
        customerId: order.customerId,
        customerName: order.customerName,
        sellerId: order.sellerId,
        sellerName: order.sellerName,
        productId: order.productId,
        itemName: order.itemName,
        amountInr: order.amountInr,
        paymentMethod: order.paymentMethod,
        reasonCode: opts.reasonCode,
        phase: opts.mismatch ? 'return' : 'refund',
        breakType: opts.breakType,
        counterparties: makeCounterparties(marketplaceName, order.sellerName),
      },
      caseTime
    ).case;

    if (opts.mismatch) {
      built = applyEvidence(
        built,
        {
          type: 'return_photo',
          fileName: 'mismatch-return.jpg',
          photo: { sameProductLikelihood: 0.2, modelMatch: false },
        },
        caseTime
      ).case;
    }

    if (opts.overdue) {
      built = escalate(built, { note: 'Seed SLA breached.' }, caseTime).case;
      built = {
        ...built,
        overdue: true,
        deadlineAt: new Date(caseTime.getTime() + DAY_MS).toISOString(),
      };
    }

    cases.push(built);
  };

  // CUST-1006 (REVIEW_REQUIRED #1): 10 non-rail refunds on 14 orders, 6 mismatches, 7 high-value
  for (let i = 0; i < 10; i++) {
    addCaseWithOrder({
      customerId: 'CUST-1006',
      sellerId: i < 3 ? 'SELL-205' : i < 7 ? 'SELL-202' : 'SELL-204',
      ageDays: 4 + i * 2,
      amountInr: i < 7 ? 6200 : 2800,
      reasonCode: i < 3 ? 'not_as_described' : 'changed_mind',
      breakType: i >= 3 && i < 7 ? 'no_reference' : 'none',
      mismatch: i < 6,
      overdue: i >= 3 && i < 7,
    });
  }

  // CUST-1007 (REVIEW_REQUIRED #2): 9 non-rail refunds on 12 orders, 5 mismatches, 6 high-value
  for (let i = 0; i < 9; i++) {
    addCaseWithOrder({
      customerId: 'CUST-1007',
      sellerId: i < 4 ? 'SELL-202' : i < 7 ? 'SELL-205' : 'SELL-204',
      ageDays: 4 + i * 2,
      amountInr: i < 6 ? 5800 : 2400,
      reasonCode: i >= 4 && i < 7 ? 'not_as_described' : 'defective',
      breakType: i < 4 ? 'no_reference' : 'none',
      mismatch: i < 5,
      overdue: i < 4,
    });
  }

  // CUST-1008 (WATCH): 4 non-rail refunds on 10 orders, 1 mismatch, 1 high-value -> WATCH (35-65)
  for (let i = 0; i < 4; i++) {
    addCaseWithOrder({
      customerId: 'CUST-1008',
      sellerId: 'SELL-206',
      ageDays: 6 + i * 4,
      amountInr: i === 0 ? 5500 : 2200,
      reasonCode: 'wrong_item',
      breakType: 'none',
      mismatch: i === 0,
    });
  }

  // SELL-202 (REVIEW_REQUIRED #1): 8 more (1 + 4 + 4 + 8 = 17 returns on 22 orders)
  for (let i = 0; i < 8; i++) {
    addCaseWithOrder({
      customerId: ['CUST-1009', 'CUST-1010', 'CUST-1011', 'CUST-1012'][i % 4],
      sellerId: 'SELL-202',
      ageDays: 3 + i * 2,
      amountInr: 4200,
      reasonCode: i < 4 ? 'not_as_described' : 'defective',
      breakType: 'no_reference',
      mismatch: i < 5,
      overdue: true,
    });
  }

  // SELL-205 (REVIEW_REQUIRED #2, high not_as_described): 10 more (3 + 3 + 10 = 16 returns on 22 orders)
  for (let i = 0; i < 10; i++) {
    addCaseWithOrder({
      customerId: ['CUST-1009', 'CUST-1010', 'CUST-1011', 'CUST-1012', 'CUST-1013'][i % 5],
      sellerId: 'SELL-205',
      ageDays: 3 + i * 2,
      amountInr: 3600,
      reasonCode: 'not_as_described',
      breakType: i < 7 ? 'no_reference' : 'none',
      mismatch: i < 6,
      overdue: i < 7,
    });
  }

  // 6 rail-break cases on trusted customers (excluded from customer risk!)
  for (let i = 0; i < 6; i++) {
    addCaseWithOrder({
      customerId: ['CUST-1009', 'CUST-1010', 'CUST-1011', 'CUST-1012'][i % 4],
      sellerId: ['SELL-201', 'SELL-203', 'SELL-204', 'SELL-207'][i % 4],
      ageDays: 7 + i * 4,
      amountInr: 3200,
      reasonCode: 'not_received',
      breakType: (['paid_not_credited', 'stuck_settlement', 'duplicate_debit'] as const)[i % 3],
    });
  }

  // 8 routine low-risk cases -> 5 + 10 + 9 + 4 + 8 + 10 + 6 + 8 = 60 cases total!
  for (let i = 0; i < 8; i++) {
    addCaseWithOrder({
      customerId: ['CUST-1001', 'CUST-1003', 'CUST-1009', 'CUST-1013'][i % 4],
      sellerId: ['SELL-201', 'SELL-203', 'SELL-204', 'SELL-206', 'SELL-207', 'SELL-208'][i % 6],
      ageDays: 10 + i * 4,
      amountInr: 1999 + (i % 3) * 500,
      reasonCode: i % 2 === 0 ? 'wrong_item' : 'defective',
      breakType: 'none',
    });
  }

  // 3) Fill remaining 160 delivered orders so every customer and seller matches exact target counts (total = 220)
  const remCustomers: string[] = [];
  for (const c of SEED_CUSTOMERS) {
    const left = customerRemaining.get(c.id) ?? 0;
    for (let i = 0; i < left; i++) remCustomers.push(c.id);
  }
  const remSellers: string[] = [];
  for (const s of SEED_SELLERS) {
    const left = sellerRemaining.get(s.id) ?? 0;
    for (let i = 0; i < left; i++) remSellers.push(s.id);
  }

  for (let i = 0; i < remCustomers.length; i++) {
    const custId = remCustomers[i];
    const sellId = remSellers[i];
    const ageDays = 2 + ((i * 7) % 75);
    const method = (['upi', 'card', 'wallet', 'netbanking'] as const)[i % 4];
    const cust = SEED_CUSTOMERS.find((c) => c.id === custId)!;
    const sell = SEED_SELLERS.find((s) => s.id === sellId)!;
    orders.push({
      id: `ORD-SEED-${String(i + 1).padStart(3, '0')}`,
      marketplaceId,
      customerId: cust.id,
      customerName: cust.name,
      sellerId: sell.id,
      sellerName: sell.name,
      productId: `PROD-${sell.id}`,
      itemName: `${sell.category} Order #${i + 1}`,
      amountInr: 1499 + (i % 5) * 400,
      paymentMethod: method,
      status: 'delivered',
      placedAt: new Date(now.getTime() - ageDays * DAY_MS).toISOString(),
    });
  }

  return { products, orders, cases };
}

export async function seedMarketplaceTrustData(
  repos: RepoBundle,
  marketplace: MarketplaceRecord,
  now: Date = new Date()
): Promise<{ productsCount: number; ordersCount: number; casesCount: number }> {
  const payload = buildTrustSeedData(marketplace.id, marketplace.name, now);

  await repos.products.upsertMany(marketplace.id, payload.products);

  if (repos.orders.upsertMany) {
    await repos.orders.upsertMany(payload.orders);
  } else {
    for (const order of payload.orders) {
      await repos.orders.upsert(order);
    }
  }

  if (repos.cases.upsertMany) {
    await repos.cases.upsertMany(payload.cases);
    const allEvents = payload.cases.flatMap((c) => c.eventLog);
    await repos.events.append(allEvents, marketplace.id);
  } else {
    for (const c of payload.cases) {
      const { created } = await repos.cases.createIdempotent(c);
      if (created && c.eventLog.length > 0) {
        await repos.events.append(c.eventLog, marketplace.id);
      }
    }
  }

  return {
    productsCount: payload.products.length,
    ordersCount: payload.orders.length,
    casesCount: payload.cases.length,
  };
}

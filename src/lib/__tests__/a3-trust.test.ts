import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Case, Order, RiskRow } from '@/lib/api-types';
import { createCase, type CounterpartiesInput } from '@/lib/dueback-engine';
import { GET as getCustomerRiskRoute } from '@/app/api/v1/console/risk/customers/route';
import { GET as getSellerRiskRoute } from '@/app/api/v1/console/risk/sellers/route';
import { POST as resetDemoRoute } from '@/app/api/v1/console/demo/reset/route';
import { computeCustomerRisk, computeSellerRisk } from '@/server/trust';
import { buildTrustSeedData } from '@/server/trust/seed-data';

const FIXED_NOW = new Date('2026-12-12T00:00:00.000Z');
const TEST_CONSOLE_PASS = 'test-console-pass';
const TEST_API_KEY = 'test-dueback-key';

const CP: CounterpartiesInput = {
  marketplace: { name: 'BazaarNorth', isSimulated: false },
  seller: { name: 'Merchant', isSimulated: false },
  gateway: { name: 'PayBridge', isSimulated: true },
  acquiringBank: { name: 'Indus Bank', isSimulated: true },
  issuingBank: { name: 'Deccan Bank', isSimulated: true },
};

function makeOrder(
  id: string,
  customerId: string,
  sellerId: string,
  daysAgo: number,
  amountInr = 2500
): Order {
  return {
    id,
    marketplaceId: 'bazaarnorth',
    customerId,
    customerName: customerId,
    sellerId,
    sellerName: sellerId,
    productId: `PROD-${sellerId}`,
    itemName: 'Test Item',
    amountInr,
    paymentMethod: 'upi',
    status: 'delivered',
    placedAt: new Date(FIXED_NOW.getTime() - daysAgo * 86_400_000).toISOString(),
  };
}

describe('A3 trust engine & seed', () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    delete (globalThis as Record<string, unknown>).__duebackMemoryRepos;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.DEMO_API_KEY = TEST_API_KEY;
    process.env.DEMO_CONSOLE_PASSWORD = TEST_CONSOLE_PASS;
  });

  afterEach(() => {
    process.env = { ...prevEnv };
    delete (globalThis as Record<string, unknown>).__duebackMemoryRepos;
  });

  it('never flags small samples as risky (INSUFFICIENT_HISTORY for <5 customer orders or <20 seller orders)', () => {
    const orders: Order[] = [];
    const cases: Case[] = [];

    // Customer with 3 orders and 3 refunds (< 5 orders -> INSUFFICIENT_HISTORY)
    for (let i = 0; i < 3; i++) {
      const ord = makeOrder(`ORD-SM-${i}`, 'CUST-SMALL', 'SELL-SMALL', 2 + i, 9000);
      orders.push(ord);
      cases.push(
        createCase(
          {
            orderId: ord.id,
            marketplaceId: 'bazaarnorth',
            customerId: ord.customerId,
            customerName: ord.customerName,
            sellerId: ord.sellerId,
            productId: ord.productId,
            itemName: ord.itemName,
            amountInr: ord.amountInr,
            paymentMethod: 'upi',
            reasonCode: 'not_as_described',
            counterparties: CP,
          },
          FIXED_NOW
        ).case
      );
    }

    const custRows = computeCustomerRisk(orders, cases, undefined, FIXED_NOW);
    expect(custRows).toHaveLength(1);
    expect(custRows[0].tier).toBe('INSUFFICIENT_HISTORY');

    // Seller with 10 orders and 8 returns (< 20 orders -> INSUFFICIENT_HISTORY)
    for (let i = 3; i < 10; i++) {
      const ord = makeOrder(`ORD-SM-${i}`, `CUST-OTHER-${i}`, 'SELL-SMALL', 2 + i, 3000);
      orders.push(ord);
    }
    const sellRows = computeSellerRisk(orders, cases, [], undefined, FIXED_NOW);
    const smallSeller = sellRows.find((r) => r.id === 'SELL-SMALL');
    expect(smallSeller?.orders90).toBe(10);
    expect(smallSeller?.tier).toBe('INSUFFICIENT_HISTORY');
  });

  it('flags a heavy refunder with mismatches and high-value refunds as REVIEW_REQUIRED', () => {
    const orders: Order[] = [];
    const cases: Case[] = [];

    for (let i = 0; i < 10; i++) {
      const ord = makeOrder(`ORD-HV-${i}`, 'CUST-HEAVY', 'SELL-1', 3 + i * 2, 7500);
      orders.push(ord);
      if (i < 8) {
        const c = createCase(
          {
            orderId: ord.id,
            marketplaceId: 'bazaarnorth',
            customerId: 'CUST-HEAVY',
            customerName: 'Heavy Refunder',
            sellerId: 'SELL-1',
            productId: 'PROD-1',
            itemName: 'Expensive Item',
            amountInr: 7500,
            paymentMethod: 'upi',
            reasonCode: 'changed_mind',
            counterparties: CP,
          },
          FIXED_NOW
        ).case;
        c.ruleMatch.unclearReason = 'EVIDENCE_MISMATCH: Return photo mismatch';
        cases.push(c);
      }
    }

    const rows = computeCustomerRisk(orders, cases, undefined, FIXED_NOW);
    expect(rows[0].tier).toBe('REVIEW_REQUIRED');
    expect(rows[0].score).toBeGreaterThan(65);
    expect(rows[0].reasons.some((r) => r.includes('refund'))).toBe(true);
  });

  it('excludes payment-rail breaks from customer risk and attributes them away from innocent sellers', () => {
    const orders: Order[] = [];
    const cases: Case[] = [];
    const railBreaks = ['paid_not_credited', 'stuck_settlement', 'duplicate_debit'] as const;

    for (let i = 0; i < 20; i++) {
      const ord = makeOrder(`ORD-RAIL-${i}`, 'CUST-RAIL', 'SELL-RAIL', 3 + i, 4999);
      orders.push(ord);
      if (i < 6) {
        cases.push(
          createCase(
            {
              orderId: ord.id,
              marketplaceId: 'bazaarnorth',
              customerId: 'CUST-RAIL',
              customerName: 'Rail Victim',
              sellerId: 'SELL-RAIL',
              productId: 'PROD-RAIL',
              itemName: 'Item',
              amountInr: 4999,
              paymentMethod: 'upi',
              reasonCode: 'not_received',
              breakType: railBreaks[i % 3],
              counterparties: CP,
            },
            FIXED_NOW
          ).case
        );
      }
    }

    const custRows = computeCustomerRisk(orders, cases, undefined, FIXED_NOW);
    expect(custRows[0].refunds90).toBe(0);
    expect(custRows[0].tier).toBe('TRUSTED');
    expect(custRows[0].reasons.some((r) => r.includes('payment-rail break(s) excluded'))).toBe(true);

    const sellRows = computeSellerRisk(orders, cases, [], undefined, FIXED_NOW);
    expect(sellRows[0].refunds90).toBe(0);
    expect(sellRows[0].tier).toBe('TRUSTED');
  });

  it('seed produces 15 customers, 8 sellers, ~220 orders, 60 cases, and required risk tiers', () => {
    const seed = buildTrustSeedData('bazaarnorth', 'BazaarNorth', FIXED_NOW);
    expect(seed.orders).toHaveLength(220);
    expect(seed.cases).toHaveLength(60);

    // Includes all 5 flagship demo cases
    const caseIds = new Set(seed.cases.map((c) => c.id));
    for (const id of [
      'RF-2026-4999',
      'RF-2026-4812',
      'RF-2026-4755',
      'RF-2026-4602',
      'RF-2026-4410',
    ]) {
      expect(caseIds.has(id)).toBe(true);
    }

    const customerRows = computeCustomerRisk(seed.orders, seed.cases, undefined, FIXED_NOW);
    const sellerRows = computeSellerRisk(
      seed.orders,
      seed.cases,
      seed.products,
      undefined,
      FIXED_NOW
    );

    expect(customerRows).toHaveLength(15);
    expect(sellerRows).toHaveLength(8);

    const reviewCust = customerRows.filter((r) => r.tier === 'REVIEW_REQUIRED');
    const watchCust = customerRows.filter((r) => r.tier === 'WATCH');
    const reviewSell = sellerRows.filter((r) => r.tier === 'REVIEW_REQUIRED');

    expect(reviewCust.length).toBeGreaterThanOrEqual(2);
    expect(watchCust.length).toBeGreaterThanOrEqual(1);
    expect(reviewSell.length).toBeGreaterThanOrEqual(2);

    // Confirm one REVIEW_REQUIRED seller has high not_as_described share
    const highNadSeller = reviewSell.find((r) =>
      r.reasons.some((reason) => reason.includes('not_as_described'))
    );
    expect(highNadSeller).toBeDefined();
  });

  it('serves sorted risk endpoints with ?tier= filter and reruns seed on demo/reset', async () => {
    const resetRes = await resetDemoRoute(
      new Request('http://localhost:3000/api/v1/console/demo/reset', {
        method: 'POST',
        headers: { 'x-console-password': TEST_CONSOLE_PASS },
      })
    );
    expect(resetRes.status).toBe(200);
    const resetBody = (await resetRes.json()) as { seededOrders: number; seededCases: number };
    expect(resetBody.seededOrders).toBe(220);
    expect(resetBody.seededCases).toBe(60);

    const custRes = await getCustomerRiskRoute(
      new Request('http://localhost:3000/api/v1/console/risk/customers', {
        headers: { 'x-console-password': TEST_CONSOLE_PASS },
      })
    );
    expect(custRes.status).toBe(200);
    const { rows: custRows } = (await custRes.json()) as { rows: RiskRow[] };
    expect(custRows).toHaveLength(15);
    for (let i = 1; i < custRows.length; i++) {
      expect(custRows[i - 1].score).toBeGreaterThanOrEqual(custRows[i].score);
    }

    const watchOnlyRes = await getCustomerRiskRoute(
      new Request('http://localhost:3000/api/v1/console/risk/customers?tier=WATCH', {
        headers: { 'x-console-password': TEST_CONSOLE_PASS },
      })
    );
    const { rows: watchRows } = (await watchOnlyRes.json()) as { rows: RiskRow[] };
    expect(watchRows.length).toBeGreaterThanOrEqual(1);
    expect(watchRows.every((r) => r.tier === 'WATCH')).toBe(true);

    const sellRes = await getSellerRiskRoute(
      new Request('http://localhost:3000/api/v1/console/risk/sellers?tier=REVIEW_REQUIRED', {
        headers: { 'x-console-password': TEST_CONSOLE_PASS },
      })
    );
    expect(sellRes.status).toBe(200);
    const { rows: sellRows } = (await sellRes.json()) as { rows: RiskRow[] };
    expect(sellRows.length).toBeGreaterThanOrEqual(2);
  });
});

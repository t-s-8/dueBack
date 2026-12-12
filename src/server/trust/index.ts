import type { Case, Order, Product, RiskRow, RiskTier } from '../../lib/api-types';
import type { MarketplaceRecord } from '../repos/types';

const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_DAYS = 90;
const HALF_LIFE_DAYS = 60;
const DEFAULT_HIGH_VALUE_INR = 5000;

const RAIL_BREAKS = new Set(['paid_not_credited', 'stuck_settlement', 'duplicate_debit']);

export interface TrustThresholds {
  trustedMax: number;
  watchMax: number;
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function decayWeight(timestampIso: string, now: Date): number | null {
  const ts = Date.parse(timestampIso);
  if (Number.isNaN(ts)) return null;
  const ageDays = Math.max(0, (now.getTime() - ts) / DAY_MS);
  if (ageDays > WINDOW_DAYS) return null;
  return Math.pow(0.5, ageDays / HALF_LIFE_DAYS);
}

export function getTrustThresholds(marketplace?: MarketplaceRecord): TrustThresholds {
  const raw = marketplace?.config?.riskThresholds as
    | { trustedMax?: unknown; watchMax?: unknown }
    | undefined;
  const trustedMax =
    typeof raw?.trustedMax === 'number' && Number.isFinite(raw.trustedMax)
      ? raw.trustedMax
      : 35;
  const watchMax =
    typeof raw?.watchMax === 'number' && Number.isFinite(raw.watchMax)
      ? raw.watchMax
      : 65;
  return { trustedMax, watchMax };
}

export function classifyTier(score: number, thresholds: TrustThresholds): RiskTier {
  if (score < thresholds.trustedMax) return 'TRUSTED';
  if (score <= thresholds.watchMax) return 'WATCH';
  return 'REVIEW_REQUIRED';
}

export function isRailBreakCase(c: Case): boolean {
  return RAIL_BREAKS.has(c.ruleMatch.breakType);
}

export function isEvidenceMismatchCase(c: Case): boolean {
  if (c.ruleMatch.unclearReason?.includes('EVIDENCE_MISMATCH')) return true;
  return c.eventLog.some(
    (ev) =>
      ev.action.includes('EVIDENCE_MISMATCH') ||
      (ev.metadata && ev.metadata.flag === 'EVIDENCE_MISMATCH') ||
      (ev.actor === 'ai_extractor' &&
        ev.metadata &&
        ev.metadata.signal === 'photo_mismatch')
  );
}

function pct(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

export function computeCustomerRisk(
  orders: Order[],
  cases: Case[],
  marketplace?: MarketplaceRecord,
  now: Date = new Date()
): RiskRow[] {
  const thresholds = getTrustThresholds(marketplace);
  const highValueThreshold =
    typeof marketplace?.config?.highValueInr === 'number' &&
    Number.isFinite(marketplace.config.highValueInr)
      ? marketplace.config.highValueInr
      : DEFAULT_HIGH_VALUE_INR;

  // Group 90-day orders by customer
  const customerMap = new Map<
    string,
    {
      id: string;
      name: string;
      orders90: number;
      wOrders: number;
      refunds90: number;
      wRefunds: number;
      mismatches: number;
      highValueCount: number;
      railBreaksExcluded: number;
    }
  >();

  let totalWOrders = 0;
  let totalWRefunds = 0;

  for (const order of orders) {
    const w = decayWeight(order.placedAt, now);
    if (w === null) continue;
    totalWOrders += w;

    const entry = customerMap.get(order.customerId) ?? {
      id: order.customerId,
      name: order.customerName,
      orders90: 0,
      wOrders: 0,
      refunds90: 0,
      wRefunds: 0,
      mismatches: 0,
      highValueCount: 0,
      railBreaksExcluded: 0,
    };
    entry.orders90 += 1;
    entry.wOrders += w;
    if (order.customerName) entry.name = order.customerName;
    customerMap.set(order.customerId, entry);
  }

  for (const c of cases) {
    const w = decayWeight(c.createdAt, now);
    if (w === null) continue;

    const entry = customerMap.get(c.customerId) ?? {
      id: c.customerId,
      name: c.customerName,
      orders90: 0,
      wOrders: 0,
      refunds90: 0,
      wRefunds: 0,
      mismatches: 0,
      highValueCount: 0,
      railBreaksExcluded: 0,
    };

    if (isRailBreakCase(c)) {
      entry.railBreaksExcluded += 1;
      customerMap.set(c.customerId, entry);
      continue;
    }

    totalWRefunds += w;
    entry.refunds90 += 1;
    entry.wRefunds += w;
    if (isEvidenceMismatchCase(c)) {
      entry.mismatches += 1;
    }
    if (c.amountInr >= highValueThreshold) {
      entry.highValueCount += 1;
    }
    customerMap.set(c.customerId, entry);
  }

  const configBaseline =
    typeof marketplace?.config?.baselineRefundRate === 'number' &&
    Number.isFinite(marketplace.config.baselineRefundRate)
      ? marketplace.config.baselineRefundRate
      : undefined;

  const p0 =
    configBaseline ??
    (totalWOrders > 0 ? Math.max(0.02, Math.min(0.25, totalWRefunds / totalWOrders)) : 0.06);

  const rows: RiskRow[] = [];

  for (const entry of customerMap.values()) {
    const smoothed = (entry.wRefunds + 5 * p0) / (entry.wOrders + 5);
    const highValueShare = entry.highValueCount / Math.max(1, entry.refunds90);

    const raw =
      0.4 * Math.min(1, smoothed / 0.35) +
      0.2 * Math.min(1, entry.refunds90 / 10) +
      0.25 * (entry.mismatches / Math.max(1, entry.refunds90)) +
      0.15 * highValueShare;

    const score = Math.round(100 * clamp01(raw));
    const tier: RiskTier =
      entry.orders90 < 5 ? 'INSUFFICIENT_HISTORY' : classifyTier(score, thresholds);

    const reasons: string[] = [];
    if (entry.orders90 < 5) {
      reasons.push(
        `Only ${entry.orders90} order(s) in 90 days (minimum 5 required for risk tiering)`
      );
    }
    reasons.push(
      `${entry.refunds90} refund(s) across ${entry.orders90} orders in 90 days (${pct(smoothed)} smoothed vs baseline ${pct(p0)})`
    );
    if (entry.mismatches > 0) {
      reasons.push(
        `${entry.mismatches} evidence mismatch flag(s) across ${entry.refunds90} refund(s)`
      );
    }
    if (entry.highValueCount > 0) {
      reasons.push(
        `${entry.highValueCount} high-value refund(s) >= ₹${highValueThreshold.toLocaleString('en-IN')} (${pct(highValueShare)} share)`
      );
    }
    if (entry.railBreaksExcluded > 0) {
      reasons.push(
        `${entry.railBreaksExcluded} payment-rail break(s) excluded from customer risk (attributed to holding party)`
      );
    }

    rows.push({
      id: entry.id,
      name: entry.name,
      type: 'customer',
      tier,
      score,
      orders90: entry.orders90,
      refunds90: entry.refunds90,
      reasons,
    });
  }

  return rows.sort((a, b) => b.score - a.score || b.refunds90 - a.refunds90 || a.id.localeCompare(b.id));
}

export function computeSellerRisk(
  orders: Order[],
  cases: Case[],
  products: Product[] = [],
  marketplace?: MarketplaceRecord,
  now: Date = new Date()
): RiskRow[] {
  const thresholds = getTrustThresholds(marketplace);
  const productMap = new Map(products.map((p) => [p.id, p]));

  const sellerMap = new Map<
    string,
    {
      id: string;
      name: string;
      orders90: number;
      wOrders: number;
      returns90: number;
      wReturns: number;
      notAsDescribedCount: number;
      aiMismatchCount: number;
      slaBreachCount: number;
      railBreaksAttributedElsewhere: number;
      categoryCounts: Map<string, number>;
    }
  >();

  const categoryTotals = new Map<string, { wOrders: number; wReturns: number }>();

  const orderCategory = (o: Order): string =>
    productMap.get(o.productId)?.category || 'General';

  for (const order of orders) {
    const w = decayWeight(order.placedAt, now);
    if (w === null) continue;

    const cat = orderCategory(order);
    const catEntry = categoryTotals.get(cat) ?? { wOrders: 0, wReturns: 0 };
    catEntry.wOrders += w;
    categoryTotals.set(cat, catEntry);

    const entry = sellerMap.get(order.sellerId) ?? {
      id: order.sellerId,
      name: order.sellerName,
      orders90: 0,
      wOrders: 0,
      returns90: 0,
      wReturns: 0,
      notAsDescribedCount: 0,
      aiMismatchCount: 0,
      slaBreachCount: 0,
      railBreaksAttributedElsewhere: 0,
      categoryCounts: new Map(),
    };
    entry.orders90 += 1;
    entry.wOrders += w;
    if (order.sellerName) entry.name = order.sellerName;
    entry.categoryCounts.set(cat, (entry.categoryCounts.get(cat) ?? 0) + 1);
    sellerMap.set(order.sellerId, entry);
  }

  for (const c of cases) {
    const w = decayWeight(c.createdAt, now);
    if (w === null) continue;

    const entry = sellerMap.get(c.sellerId) ?? {
      id: c.sellerId,
      name: c.sellerName,
      orders90: 0,
      wOrders: 0,
      returns90: 0,
      wReturns: 0,
      notAsDescribedCount: 0,
      aiMismatchCount: 0,
      slaBreachCount: 0,
      railBreaksAttributedElsewhere: 0,
      categoryCounts: new Map(),
    };

    const holdingParty = c.ruleMatch.holdingParty;
    const isRailHeldByThirdParty =
      isRailBreakCase(c) && holdingParty !== null && holdingParty !== 'seller';

    if (isRailHeldByThirdParty) {
      entry.railBreaksAttributedElsewhere += 1;
      sellerMap.set(c.sellerId, entry);
      continue;
    }

    const cat = productMap.get(c.productId)?.category || 'General';
    const catEntry = categoryTotals.get(cat) ?? { wOrders: 0, wReturns: 0 };
    catEntry.wReturns += w;
    categoryTotals.set(cat, catEntry);

    entry.returns90 += 1;
    entry.wReturns += w;
    if (c.reasonCode === 'not_as_described') {
      entry.notAsDescribedCount += 1;
    }
    if (isEvidenceMismatchCase(c)) {
      entry.aiMismatchCount += 1;
    }
    if (
      (c.overdue || c.ruleMatch.breakType === 'no_reference') &&
      holdingParty === 'seller'
    ) {
      entry.slaBreachCount += 1;
    }

    sellerMap.set(c.sellerId, entry);
  }

  const configCatBaselines = (marketplace?.config?.categoryBaselines ?? {}) as Record<
    string,
    number
  >;

  const rows: RiskRow[] = [];

  for (const entry of sellerMap.values()) {
    let primaryCat = 'General';
    let topCount = -1;
    for (const [cat, count] of entry.categoryCounts.entries()) {
      if (count > topCount) {
        topCount = count;
        primaryCat = cat;
      }
    }

    const catStats = categoryTotals.get(primaryCat);
    const computedBaseline =
      catStats && catStats.wOrders > 0 ? catStats.wReturns / catStats.wOrders : 0.08;
    const categoryBaseline =
      typeof configCatBaselines[primaryCat] === 'number' && configCatBaselines[primaryCat] > 0
        ? configCatBaselines[primaryCat]
        : Math.max(0.05, Math.min(0.2, computedBaseline));

    const smoothedReturnRate = (entry.wReturns + 20 * categoryBaseline) / (entry.wOrders + 20);
    const ratio = smoothedReturnRate / categoryBaseline;
    const denomCases = Math.max(1, entry.returns90);
    const notAsDescribedShare = entry.notAsDescribedCount / denomCases;
    const aiMismatchRate = entry.aiMismatchCount / denomCases;
    const slaBreachRate = entry.slaBreachCount / denomCases;

    const raw =
      0.35 * clamp01((ratio - 1) / 2) +
      0.25 * notAsDescribedShare +
      0.2 * aiMismatchRate +
      0.2 * slaBreachRate;

    const score = Math.round(100 * clamp01(raw));
    const tier: RiskTier =
      entry.orders90 < 20 ? 'INSUFFICIENT_HISTORY' : classifyTier(score, thresholds);

    const reasons: string[] = [];
    if (entry.orders90 < 20) {
      reasons.push(
        `Only ${entry.orders90} order(s) in 90 days (minimum 20 required for seller risk tiering)`
      );
    }
    reasons.push(
      `${entry.returns90} return/refund case(s) across ${entry.orders90} orders (${pct(smoothedReturnRate)} smoothed vs ${primaryCat} baseline ${pct(categoryBaseline)}, ${ratio.toFixed(2)}x)`
    );
    if (entry.notAsDescribedCount > 0) {
      reasons.push(
        `${entry.notAsDescribedCount}/${entry.returns90} cases cite not_as_described (${pct(notAsDescribedShare)})`
      );
    }
    if (entry.slaBreachCount > 0) {
      reasons.push(
        `${entry.slaBreachCount} seller-held SLA/reference breach(es) (${pct(slaBreachRate)})`
      );
    }
    if (entry.aiMismatchCount > 0) {
      reasons.push(
        `${entry.aiMismatchCount} AI evidence mismatch flag(s) (${pct(aiMismatchRate)})`
      );
    }
    if (entry.railBreaksAttributedElsewhere > 0) {
      reasons.push(
        `${entry.railBreaksAttributedElsewhere} gateway/bank rail break(s) attributed away from seller`
      );
    }

    rows.push({
      id: entry.id,
      name: entry.name,
      type: 'seller',
      tier,
      score,
      orders90: entry.orders90,
      refunds90: entry.returns90,
      reasons,
    });
  }

  return rows.sort((a, b) => b.score - a.score || b.refunds90 - a.refunds90 || a.id.localeCompare(b.id));
}

import { describe, expect, it } from 'vitest';
import type { Case, RiskRow } from '@/lib/api-types';
import casesFixture from '@/lib/fixtures/cases.json';
import riskFixture from '@/lib/fixtures/risk.json';
import { analyzeEvidence } from '@/server/ai';

describe('A0 contract & fixtures', () => {
  it('provides 3 cases covering healthy, overdue/escalated, and resolved states', () => {
    const cases = casesFixture as unknown as Case[];
    expect(cases).toHaveLength(3);

    const healthy = cases.find((c) => c.status !== 'resolved' && !c.overdue);
    const overdueEscalated = cases.find((c) => c.status === 'escalated' && c.overdue);
    const resolved = cases.find((c) => c.status === 'resolved');

    expect(healthy).toBeDefined();
    expect(overdueEscalated).toBeDefined();
    expect(resolved).toBeDefined();
    expect(resolved?.ruleMatch.breakType).toBe('none');

    for (const c of cases) {
      expect(c.marketplaceId).toBeTruthy();
      expect(c.customerId).toBeTruthy();
      expect(c.sellerId).toBeTruthy();
      expect(c.productId).toBeTruthy();
      expect(c.version).toBeGreaterThanOrEqual(1);
    }
  });

  it('provides 6 risk rows covering all four risk tiers', () => {
    const rows = riskFixture as unknown as RiskRow[];
    expect(rows).toHaveLength(6);

    const tiers = new Set(rows.map((r) => r.tier));
    expect(tiers).toEqual(
      new Set(['TRUSTED', 'WATCH', 'REVIEW_REQUIRED', 'INSUFFICIENT_HISTORY'])
    );
  });

  it('stubs analyzeEvidence() for bank_sms and return_photo', async () => {
    const smsRes = await analyzeEvidence({
      caseId: 'RF-2026-4999',
      type: 'bank_sms',
      text: '11 Dec CR Rs 4,999.00 REF 634590128841 BAZAARNORTH REFUND',
    });
    expect(smsRes.signal).toBe('credit_confirmed');
    expect(smsRes.extractedRef).toBe('634590128841');
    expect(smsRes.extractedAmountInr).toBe(4999);
    expect(smsRes.provider).toBe('fixtures');

    const photoRes = await analyzeEvidence({
      caseId: 'RF-2026-4812',
      type: 'return_photo',
      fileName: 'keyboard-return.jpg',
    });
    expect(photoRes.signal).toBe('photo_match');
    expect(photoRes.provider).toBe('fixtures');
  });
});

import { describe, expect, it } from 'vitest';
import type { PaymentMethod } from '@/lib/api-types';
import {
  applyEvidence,
  closeUnresolved,
  confirmCredit,
  createCase,
  escalate,
  mapBankDirection,
  markOverdue,
  toggleOverdue,
  unmapBankDirection,
  type CounterpartiesInput,
} from '@/lib/dueback-engine';

const FIXED_NOW = new Date('2026-12-10T10:00:00.000Z');

const CUSTOM_COUNTERPARTIES: CounterpartiesInput = {
  marketplace: { name: 'ShopKart India', isSimulated: false },
  seller: { name: 'Atelier Crafts LLP', isSimulated: false },
  gateway: { name: 'SwiftPay Rail', isSimulated: true },
  acquiringBank: { name: 'Apex Merchant Bank', isSimulated: true },
  issuingBank: { name: 'Sahyadri Retail Bank', isSimulated: true },
};

function makeBaseInput(overrides: Partial<Parameters<typeof createCase>[0]> = {}) {
  return {
    orderId: 'ORD-99100',
    marketplaceId: 'MKT-SHOPKART',
    customerId: 'CUST-99',
    customerName: 'Aarav Mehta',
    sellerId: 'SELL-44',
    productId: 'PROD-12',
    itemName: 'Ceramic Vase',
    amountInr: 4999,
    paymentMethod: 'upi' as PaymentMethod,
    reasonCode: 'not_received' as const,
    phase: 'refund' as const,
    counterparties: CUSTOM_COUNTERPARTIES,
    ...overrides,
  };
}

describe('Dueback pure engine (A1)', () => {
  describe('break type classification', () => {
    it('detects paid_not_credited (RULE-PNC-04)', () => {
      const res = createCase(
        makeBaseInput({
          signals: {
            sellerMarkedPaid: true,
            railRef: 'UTR12345', // truncated < 12 chars
            issuingBankCredited: false,
          },
        }),
        FIXED_NOW
      );
      expect(res.case.status).toBe('break_detected');
      expect(res.case.ruleMatch.breakType).toBe('paid_not_credited');
      expect(res.case.ruleMatch.ruleId).toBe('RULE-PNC-04');
      expect(res.case.ruleMatch.holdingParty).toBe('acquiring_bank');
      expect(res.events).toHaveLength(2);
    });

    it('detects no_reference (RULE-NOREF-02)', () => {
      const res = createCase(
        makeBaseInput({
          signals: {
            sellerMarkedPaid: true,
            railRef: null,
          },
        }),
        FIXED_NOW
      );
      expect(res.case.status).toBe('break_detected');
      expect(res.case.ruleMatch.breakType).toBe('no_reference');
      expect(res.case.ruleMatch.ruleId).toBe('RULE-NOREF-02');
      expect(res.case.ruleMatch.holdingParty).toBe('seller');
      expect(res.case.ruleMatch.deadlineHours).toBe(24);
    });

    it('detects stuck_settlement (RULE-STUCK-03)', () => {
      const res = createCase(
        makeBaseInput({
          signals: {
            gatewayQueuedHours: 72,
          },
        }),
        FIXED_NOW
      );
      expect(res.case.status).toBe('break_detected');
      expect(res.case.ruleMatch.breakType).toBe('stuck_settlement');
      expect(res.case.ruleMatch.ruleId).toBe('RULE-STUCK-03');
      expect(res.case.ruleMatch.holdingParty).toBe('gateway');
      expect(res.case.ruleMatch.deadlineHours).toBe(24);
    });

    it('detects duplicate_debit (RULE-DUP-01)', () => {
      const res = createCase(
        makeBaseInput({
          signals: {
            captureCount: 2,
          },
        }),
        FIXED_NOW
      );
      expect(res.case.status).toBe('break_detected');
      expect(res.case.ruleMatch.breakType).toBe('duplicate_debit');
      expect(res.case.ruleMatch.ruleId).toBe('RULE-DUP-01');
      expect(res.case.ruleMatch.holdingParty).toBe('acquiring_bank');
    });
  });

  describe('createCase counterparties, healthy deadlines, and unclear-rule fallback', () => {
    it('uses provided counterparties with zero hardcoded BazaarNorth/PayBridge names', () => {
      const res = createCase(makeBaseInput(), FIXED_NOW);
      const partyNames = res.case.parties.map((p) => p.name);
      expect(partyNames).toEqual([
        'ShopKart India',
        'Atelier Crafts LLP',
        'SwiftPay Rail',
        'Apex Merchant Bank',
        'Sahyadri Retail Bank',
      ]);
      expect(JSON.stringify(res.case)).not.toMatch(/BazaarNorth|PayBridge|Indus Merchant|Deccan Citizen/i);
    });

    it.each<[PaymentMethod, number]>([
      ['wallet', 1],
      ['upi', 2],
      ['netbanking', 5],
      ['card', 7],
      ['cod', 7],
    ])('assigns healthy opened defaults and %s deadline (%i days)', (method, expectedDays) => {
      const res = createCase(makeBaseInput({ paymentMethod: method }), FIXED_NOW);
      expect(res.case.status).toBe('opened');
      expect(res.case.ruleMatch.breakType).toBe('none');
      expect(res.case.ruleMatch.holdingParty).toBeNull();
      expect(res.case.overdue).toBe(false);

      const diffMs = Date.parse(res.case.deadlineAt!) - FIXED_NOW.getTime();
      expect(diffMs).toBe(expectedDays * 24 * 60 * 60 * 1000);
    });

    it('sets ruleMatch.unclearReason and routes to human when no rule matches', () => {
      const res = createCase(
        makeBaseInput({
          signals: { ruleContextKnown: false },
        }),
        FIXED_NOW
      );
      expect(res.case.ruleMatch.unclearReason).toBeTruthy();
      expect(res.case.ruleMatch.deadlineHours).toBeNull();
      expect(res.case.deadlineAt).toBeNull();
      expect(res.case.escalation.recipientDesk).toMatch(/Human/i);
      expect(res.events.some((e) => e.action.includes('Human Review'))).toBe(true);
    });
  });

  describe('applyEvidence bank SMS rules', () => {
    it('resolves ONLY when UTR valid, amount present, amount matches, and direction is credit', () => {
      const opened = createCase(makeBaseInput({ breakType: 'paid_not_credited' }), FIXED_NOW).case;
      const res = applyEvidence(
        opened,
        {
          type: 'bank_sms',
          text: '11 Dec CR Rs 4,999.00 REF 634590128841 SHOPKART REFUND',
        },
        FIXED_NOW
      );
      expect(res.ok).toBe(true);
      expect(res.autoResolved).toBe(true);
      expect(res.case.status).toBe('resolved');
      expect(res.case.threeStates.credited.done).toBe(true);
    });

    it('keeps case open and logs "amount missing, needs confirmation" when credit UTR has no amount', () => {
      const opened = createCase(makeBaseInput({ breakType: 'paid_not_credited' }), FIXED_NOW).case;
      const res = applyEvidence(
        opened,
        {
          type: 'bank_sms',
          text: 'Credited via UTR 634590128841 from SHOPKART',
        },
        FIXED_NOW
      );
      expect(res.ok).toBe(true);
      expect(res.autoResolved).toBe(false);
      expect(res.case.status).toBe('break_detected');
      expect(res.events[0].detail.toLowerCase()).toContain('amount missing, needs confirmation');
    });

    it('keeps case open when amount mismatches, UTR is short, or direction is debit', () => {
      const base = createCase(makeBaseInput({ breakType: 'paid_not_credited' }), FIXED_NOW).case;

      const mismatch = applyEvidence(
        base,
        { type: 'bank_sms', text: '11 Dec CR Rs 3,000 REF 634590128841' },
        FIXED_NOW
      );
      expect(mismatch.autoResolved).toBe(false);
      expect(mismatch.case.status).toBe('break_detected');

      const shortUtr = applyEvidence(
        base,
        { type: 'bank_sms', text: '11 Dec CR Rs 4,999 REF UTR409128' },
        FIXED_NOW
      );
      expect(shortUtr.autoResolved).toBe(false);
      expect(shortUtr.case.status).toBe('break_detected');

      const debitOnly = applyEvidence(
        base,
        { type: 'bank_sms', text: '11 Dec DR Rs 4,999 REF 634590128841' },
        FIXED_NOW
      );
      expect(debitOnly.autoResolved).toBe(false);
      expect(debitOnly.case.status).toBe('break_detected');
    });

    it('rejects new evidence on already-resolved cases', () => {
      const base = createCase(makeBaseInput({ breakType: 'paid_not_credited' }), FIXED_NOW).case;
      const resolved = confirmCredit(base, { utr: '634590128841' }, FIXED_NOW).case;

      const rejected = applyEvidence(
        resolved,
        { type: 'bank_sms', text: '12 Dec CR Rs 4,999 REF 634590128842' },
        FIXED_NOW
      );
      expect(rejected.ok).toBe(false);
      expect(rejected.code).toBe('ALREADY_RESOLVED');
      expect(rejected.events).toHaveLength(0);
      expect(rejected.case.evidence).toHaveLength(resolved.evidence.length);
    });
  });

  describe('applyEvidence return photo rules', () => {
    it('flags EVIDENCE_MISMATCH and routes to human review when sameProductLikelihood < 0.4', () => {
      const base = createCase(makeBaseInput({ phase: 'return' }), FIXED_NOW).case;
      const res = applyEvidence(
        base,
        {
          type: 'return_photo',
          fileName: 'return-item.jpg',
          sameProductLikelihood: 0.25,
          modelMatch: true,
        },
        FIXED_NOW
      );
      expect(res.ok).toBe(true);
      expect(res.code).toBe('EVIDENCE_MISMATCH');
      expect(res.case.status).not.toBe('resolved');
      expect(res.case.status).not.toBe('closed_unresolved');
      expect(res.case.ruleMatch.unclearReason).toContain('EVIDENCE_MISMATCH');
      expect(res.events[0].action).toContain('EVIDENCE_MISMATCH');
    });

    it('flags EVIDENCE_MISMATCH when modelMatch is false and never auto-approves or rejects on photo', () => {
      const base = createCase(makeBaseInput({ phase: 'return' }), FIXED_NOW).case;
      const mismatch = applyEvidence(
        base,
        {
          type: 'return_photo',
          fileName: 'wrong-box.jpg',
          sameProductLikelihood: 0.85,
          modelMatch: false,
        },
        FIXED_NOW
      );
      expect(mismatch.code).toBe('EVIDENCE_MISMATCH');
      expect(mismatch.case.status).toBe('opened');

      const match = applyEvidence(
        base,
        {
          type: 'return_photo',
          fileName: 'good-vase.jpg',
          sameProductLikelihood: 0.95,
          modelMatch: true,
        },
        FIXED_NOW
      );
      expect(match.ok).toBe(true);
      expect(match.autoResolved).toBe(false);
      expect(match.case.status).toBe('opened');
      expect(match.case.threeStates.credited.done).toBe(false);
    });

    it('accepts optional photo object with modelMatch undefined and likelihood 0.2 and flags EVIDENCE_MISMATCH', () => {
      const base = createCase(makeBaseInput({ phase: 'return' }), FIXED_NOW).case;
      const res = applyEvidence(
        base,
        {
          type: 'return_photo',
          fileName: 'unclear-photo.jpg',
          photo: {
            sameProductLikelihood: 0.2,
            brandMatch: true,
            colorMatch: false,
          },
        },
        FIXED_NOW
      );
      expect(res.ok).toBe(true);
      expect(res.code).toBe('EVIDENCE_MISMATCH');
      expect(res.case.status).toBe('opened');
      expect(res.case.ruleMatch.unclearReason).toContain('EVIDENCE_MISMATCH');
      expect(res.events[0].action).toContain('EVIDENCE_MISMATCH');
      expect(res.events[0].metadata).toMatchObject({
        flag: 'EVIDENCE_MISMATCH',
        humanReviewRequired: true,
        sameProductLikelihood: 0.2,
        brandMatch: true,
        colorMatch: false,
      });
    });
  });

  describe('mapBankDirection and unmapBankDirection', () => {
    it('maps bank directions to evidence signals and back, and feeds applyEvidence', () => {
      expect(mapBankDirection('credit')).toBe('credit_confirmed');
      expect(mapBankDirection('debit')).toBe('debit_present');
      expect(mapBankDirection('unknown')).toBe('unknown');

      expect(unmapBankDirection('credit_confirmed')).toBe('credit');
      expect(unmapBankDirection('debit_present')).toBe('debit');
      expect(unmapBankDirection('unknown')).toBe('unknown');
      expect(unmapBankDirection('photo_match')).toBe('unknown');

      const opened = createCase(makeBaseInput({ breakType: 'paid_not_credited' }), FIXED_NOW).case;
      const res = applyEvidence(
        opened,
        {
          type: 'bank_sms',
          extractedRef: '634590128841',
          extractedAmountInr: 4999,
          direction: 'credit',
        },
        FIXED_NOW
      );
      expect(res.ok).toBe(true);
      expect(res.autoResolved).toBe(true);
      expect(res.case.status).toBe('resolved');
    });
  });

  describe('markOverdue, overdue toggle, escalate, and closed_unresolved', () => {
    it('markOverdue is idempotent and escalates an overdue healthy case into stuck_settlement without statutory label', () => {
      const healthy = createCase(makeBaseInput({ paymentMethod: 'wallet' }), FIXED_NOW).case;
      expect(healthy.ruleMatch.breakType).toBe('none');

      const first = markOverdue(healthy, {}, FIXED_NOW);
      expect(first.ok).toBe(true);
      expect(first.events).toHaveLength(1);
      expect(first.case.overdue).toBe(true);
      expect(first.case.status).toBe('escalated');
      expect(first.case.ruleMatch.breakType).toBe('stuck_settlement');
      expect(first.case.ruleMatch.holdingParty).toBe('gateway');
      expect(first.case.plainLanguageSummary.toLowerCase()).toContain('stuck settlement');
      expect(JSON.stringify(first.case).toLowerCase()).not.toContain('statutory');

      const second = markOverdue(first.case, {}, FIXED_NOW);
      expect(second.events).toHaveLength(0);
      expect(second.case.eventLog).toHaveLength(first.case.eventLog.length);
      expect(second.case.version).toBe(first.case.version);
    });

    it('toggleOverdue and escalate use ruleMatch.deadlineHours instead of hardcoded 48h', () => {
      const noRefCase = createCase(makeBaseInput({ breakType: 'no_reference' }), FIXED_NOW).case;
      expect(noRefCase.ruleMatch.deadlineHours).toBe(24);

      const esc = escalate(noRefCase, {}, FIXED_NOW);
      expect(esc.case.escalation.deadlineLabel).toBe('24h demo countdown active');
      expect(esc.case.escalation.deadlineLabel.toLowerCase()).not.toContain('statutory');

      const overdue = toggleOverdue(esc.case, FIXED_NOW).case;
      expect(overdue.overdue).toBe(true);

      const cleared = toggleOverdue(overdue, FIXED_NOW).case;
      expect(cleared.overdue).toBe(false);
      expect(cleared.escalation.deadlineLabel).toBe('24h demo countdown active');
      expect(cleared.escalation.deadlineLabel).not.toContain('48h');
    });

    it('wires closed_unresolved and blocks further evidence or credit closure', () => {
      const base = createCase(makeBaseInput({ breakType: 'no_reference' }), FIXED_NOW).case;
      const closed = closeUnresolved(
        base,
        { reason: 'Seller ceased operations; escalated to external grievance portal.' },
        FIXED_NOW
      );
      expect(closed.ok).toBe(true);
      expect(closed.case.status).toBe('closed_unresolved');
      expect(closed.case.overdue).toBe(false);
      expect(closed.case.deadlineAt).toBeNull();
      expect(closed.events[0].action).toBe('Case Closed Unresolved');

      const evAttempt = applyEvidence(
        closed.case,
        { type: 'bank_sms', text: '12 Dec CR Rs 4,999 REF 634590128841' },
        FIXED_NOW
      );
      expect(evAttempt.ok).toBe(false);
      expect(evAttempt.code).toBe('ALREADY_RESOLVED');
    });
  });
});

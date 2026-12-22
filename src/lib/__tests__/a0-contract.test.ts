import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const generateContentMock = vi.fn();
const googleGenAIConstructorMock = vi.fn();

vi.mock('@google/genai', () => {
  return {
    Type: {
      OBJECT: 'OBJECT',
      BOOLEAN: 'BOOLEAN',
      NUMBER: 'NUMBER',
      STRING: 'STRING',
      ARRAY: 'ARRAY',
    },
    GoogleGenAI: class MockGoogleGenAI {
      models = {
        generateContent: generateContentMock,
      };
      constructor(opts: { apiKey?: string }) {
        googleGenAIConstructorMock(opts);
      }
    },
  };
});

import type { Case, RiskRow } from '@/lib/api-types';
import casesFixture from '@/lib/fixtures/cases.json';
import riskFixture from '@/lib/fixtures/risk.json';
import { analyzeEvidence } from '@/server/ai';

const ThreeStateStageSchema = z.object({
  done: z.boolean(),
  timestamp: z.string().optional(),
  note: z.string(),
});

const CaseSchema: z.ZodType<Case> = z.object({
  id: z.string().min(1),
  orderId: z.string().min(1),
  marketplaceId: z.string().min(1),
  customerId: z.string().min(1),
  customerName: z.string().min(1),
  customerEmail: z.string().email(),
  sellerId: z.string().min(1),
  sellerName: z.string().min(1),
  productId: z.string().min(1),
  itemName: z.string().min(1),
  amountInr: z.number().positive(),
  paymentMethod: z.enum(['upi', 'card', 'netbanking', 'wallet', 'cod']),
  reasonCode: z.enum([
    'defective',
    'not_as_described',
    'wrong_item',
    'not_received',
    'changed_mind',
  ]),
  phase: z.enum(['return', 'refund']),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  deadlineAt: z.string().nullable(),
  daysElapsed: z.number().nonnegative(),
  status: z.enum([
    'opened',
    'break_detected',
    'escalated',
    'awaiting_credit',
    'resolved',
    'closed_unresolved',
  ]),
  overdue: z.boolean(),
  version: z.number().int().positive(),
  threeStates: z.object({
    initiated: ThreeStateStageSchema,
    processed: ThreeStateStageSchema,
    credited: ThreeStateStageSchema,
  }),
  parties: z
    .array(
      z.object({
        party: z.enum([
          'marketplace',
          'seller',
          'gateway',
          'acquiring_bank',
          'issuing_bank',
        ]),
        name: z.string().min(1),
        isSimulated: z.boolean(),
        claim: z.string(),
        referenceCode: z.string().optional(),
        timestamp: z.string(),
        proofStrength: z.enum(['verified', 'partial', 'contradiction', 'missing']),
      })
    )
    .length(5),
  evidence: z.array(
    z.object({
      id: z.string().min(1),
      sourceParty: z.enum([
        'marketplace',
        'seller',
        'gateway',
        'acquiring_bank',
        'issuing_bank',
        'customer',
      ]),
      type: z.enum([
        'order_record',
        'seller_webhook',
        'gateway_settlement',
        'bank_sms',
        'bank_statement',
      ]),
      title: z.string().min(1),
      rawSnippet: z.string(),
      extractedRef: z.string().optional(),
      extractedAmountInr: z.number().optional(),
      timestamp: z.string(),
      confidence: z.number().min(0).max(1),
      verifiedByRules: z.boolean(),
    })
  ),
  ruleMatch: z.object({
    ruleId: z.string().min(1),
    version: z.string().min(1),
    effectiveDate: z.string().min(1),
    sourceCitation: z.string().min(1),
    breakType: z.enum([
      'paid_not_credited',
      'no_reference',
      'stuck_settlement',
      'duplicate_debit',
      'none',
    ]),
    holdingParty: z
      .enum([
        'marketplace',
        'seller',
        'gateway',
        'acquiring_bank',
        'issuing_bank',
      ])
      .nullable(),
    contradictionSummary: z.string(),
    deadlineHours: z.number().nullable(),
    unclearReason: z.string().optional(),
  }),
  escalation: z.object({
    recipientParty: z.enum([
      'marketplace',
      'seller',
      'gateway',
      'acquiring_bank',
      'issuing_bank',
    ]),
    recipientDesk: z.string().min(1),
    subject: z.string().min(1),
    body: z.string().min(1),
    requiredAttachments: z.array(z.string()),
    deadlineLabel: z.string().min(1),
    sentAt: z.string().optional(),
  }),
  plainLanguageSummary: z.string().min(1),
  eventLog: z.array(
    z.object({
      id: z.string().min(1),
      caseId: z.string().min(1),
      seq: z.number().int().positive().optional(),
      timestamp: z.string(),
      actor: z.enum([
        'rules_engine',
        'customer',
        'seller',
        'support_agent',
        'gateway_mock',
        'bank_mock',
        'ai_extractor',
      ]),
      action: z.string().min(1),
      detail: z.string().min(1),
      ruleId: z.string().optional(),
    })
  ),
});

const RiskRowSchema: z.ZodType<RiskRow> = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: z.enum(['customer', 'seller']),
  tier: z.enum([
    'TRUSTED',
    'WATCH',
    'REVIEW_REQUIRED',
    'INSUFFICIENT_HISTORY',
  ]),
  score: z.number().min(0).max(100),
  orders90: z.number().int().nonnegative(),
  refunds90: z.number().int().nonnegative(),
  reasons: z.array(z.string()),
});

describe('A0 contract & fixtures', () => {
  it('parses every fixture against the Case schema and type', () => {
    const parsedCases: Case[] = z.array(CaseSchema).parse(casesFixture);
    expect(parsedCases).toHaveLength(4);

    const healthyBreak = parsedCases.find(
      (c) => c.status === 'break_detected' && !c.overdue
    );
    const healthyOpened = parsedCases.find(
      (c) =>
        c.status === 'opened' &&
        c.ruleMatch.breakType === 'none' &&
        c.phase === 'refund' &&
        c.paymentMethod === 'upi' &&
        c.reasonCode === 'defective' &&
        !c.overdue
    );
    const overdueEscalated = parsedCases.find(
      (c) => c.status === 'escalated' && c.overdue
    );
    const resolved = parsedCases.find((c) => c.status === 'resolved');

    expect(healthyBreak).toBeDefined();
    expect(healthyOpened).toBeDefined();
    expect(overdueEscalated).toBeDefined();
    expect(resolved).toBeDefined();
    expect(resolved?.ruleMatch.breakType).toBe('none');

    if (healthyOpened) {
      expect(healthyOpened.threeStates.initiated.done).toBe(true);
      expect(healthyOpened.threeStates.processed.done).toBe(false);
      expect(healthyOpened.threeStates.credited.done).toBe(false);
      const createdMs = Date.parse(healthyOpened.createdAt);
      const deadlineMs = Date.parse(healthyOpened.deadlineAt ?? '');
      expect(deadlineMs - createdMs).toBe(2 * 24 * 60 * 60 * 1000);
    }
  });

  it('provides 6 risk rows covering all four risk tiers', () => {
    const rows: RiskRow[] = z.array(RiskRowSchema).parse(riskFixture);
    expect(rows).toHaveLength(6);

    const tiers = new Set(rows.map((r) => r.tier));
    expect(tiers).toEqual(
      new Set(['TRUSTED', 'WATCH', 'REVIEW_REQUIRED', 'INSUFFICIENT_HISTORY'])
    );
  });

  afterEach(() => {
    delete process.env.DEMO_AI_MODE;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;
    generateContentMock.mockReset();
    googleGenAIConstructorMock.mockReset();
  });

  it('uses fixtures offline without filename heuristics and calls @google/genai when live', async () => {
    delete process.env.DEMO_AI_MODE;
    delete process.env.GEMINI_API_KEY;

    const smsRes = await analyzeEvidence({
      caseId: 'RF-2026-4999',
      type: 'bank_sms',
      text: '11 Dec CR Rs 4,999.00 REF 634590128841 BAZAARNORTH REFUND',
    });
    expect(smsRes.signal).toBe('credit_confirmed');
    expect(smsRes.extractedRef).toBe('634590128841');
    expect(smsRes.extractedAmountInr).toBe(4999);
    expect(smsRes.provider).toBe('fixtures');

    // Offline photo path does NOT use filename/text heuristics
    const photoOfflineRes = await analyzeEvidence({
      caseId: 'RF-2026-4812',
      type: 'return_photo',
      fileName: 'wrong-mismatch-name.jpg',
    });
    expect(photoOfflineRes.signal).toBe('photo_match');
    expect(photoOfflineRes.provider).toBe('fixtures');

    // Live path with DEMO_AI_MODE=live and GEMINI_API_KEY invokes @google/genai with image bytes
    process.env.DEMO_AI_MODE = 'live';
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    process.env.GEMINI_MODEL = 'gemini-2.5-flash';

    generateContentMock.mockResolvedValueOnce({
      text: JSON.stringify({
        matchesExpectedProduct: false,
        confidence: 0.92,
        summary: 'Photo shows a black plastic mouse instead of the brass desk lamp.',
        matchedProductAttributes: [],
        discrepancies: ['Product category mismatch'],
      }),
    });

    const liveMismatch = await analyzeEvidence({
      caseId: 'RF-2026-4812',
      type: 'return_photo',
      imageBase64: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      mimeType: 'image/jpeg',
      fileName: 'perfectly-fine-filename.jpg',
      product: {
        id: 'PROD-LAMP-01',
        title: 'Handloom Brass Desk Lamp',
        description: 'Brushed brass table lamp',
        category: 'Home Lighting',
        brand: 'Kaveri Studio',
        attributes: { color: 'Antique Brass' },
      },
    });

    expect(googleGenAIConstructorMock).toHaveBeenCalledWith({ apiKey: 'test-gemini-key' });
    expect(generateContentMock).toHaveBeenCalledTimes(1);
    const callArg = generateContentMock.mock.calls[0]?.[0] as {
      model: string;
      contents: Array<{ text?: string; inlineData?: { data: string; mimeType: string } }>;
    };
    expect(callArg.model).toBe('gemini-2.5-flash');
    expect(callArg.contents[1]?.inlineData).toEqual({
      mimeType: 'image/jpeg',
      data: '/9j/4AAQSkZJRg==',
    });
    expect(liveMismatch.provider).toBe('gemini');
    expect(liveMismatch.model).toBe('gemini-2.5-flash');
    expect(liveMismatch.signal).toBe('photo_mismatch');
    expect(liveMismatch.confidence).toBe(0.92);
    expect(liveMismatch.discrepancies).toEqual(['Product category mismatch']);
  });
});

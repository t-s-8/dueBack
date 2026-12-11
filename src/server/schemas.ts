import { z } from 'zod';

export const PaymentMethodSchema = z.enum([
  'upi',
  'card',
  'netbanking',
  'wallet',
  'cod',
]);

export const ReasonCodeSchema = z.enum([
  'defective',
  'not_as_described',
  'wrong_item',
  'not_received',
  'changed_mind',
]);

export const CasePhaseSchema = z.enum(['return', 'refund']);

export const CaseStatusSchema = z.enum([
  'opened',
  'break_detected',
  'escalated',
  'awaiting_credit',
  'resolved',
  'closed_unresolved',
]);

export const BreakTypeSchema = z.enum([
  'paid_not_credited',
  'no_reference',
  'stuck_settlement',
  'duplicate_debit',
  'none',
]);

export const ProductSchema = z.object({
  id: z.string().trim().min(1),
  title: z.string().trim().min(1),
  description: z.string().default(''),
  category: z.string().default(''),
  brand: z.string().default(''),
  priceInr: z.number().positive(),
  imageUrls: z.array(z.string()).default([]),
  attributes: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
});

export const ProductSyncSchema = z.array(ProductSchema).min(1);

export const OrderObjectSchema = z.object({
  id: z.string().trim().min(1),
  marketplaceId: z.string().trim().min(1).optional(),
  customerId: z.string().trim().min(1),
  customerName: z.string().trim().min(1),
  customerEmail: z.string().email().optional(),
  sellerId: z.string().trim().min(1),
  sellerName: z.string().trim().min(1),
  productId: z.string().trim().min(1),
  itemName: z.string().trim().min(1),
  amountInr: z.number().positive(),
  paymentMethod: PaymentMethodSchema,
  status: z
    .enum([
      'placed',
      'shipped',
      'delivered',
      'cancelled',
      'return_requested',
      'refund_initiated',
    ])
    .default('cancelled'),
  placedAt: z.string().trim().min(1),
  deliveredAt: z.string().optional(),
  gatewayName: z.string().optional(),
  acquiringBankName: z.string().optional(),
  issuingBankName: z.string().optional(),
});

export const CreateOrderBodySchema = z.union([
  z.object({ order: OrderObjectSchema }),
  OrderObjectSchema,
]);

export const CounterpartySpecSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1),
  isSimulated: z.boolean().optional(),
});

export const CreateCaseBodySchema = z.object({
  orderId: z.string().trim().min(1),
  marketplaceId: z.string().trim().min(1).optional(),
  customerId: z.string().trim().min(1).optional(),
  customerName: z.string().trim().min(1).optional(),
  customerEmail: z.string().email().optional(),
  sellerId: z.string().trim().min(1).optional(),
  sellerName: z.string().trim().min(1).optional(),
  productId: z.string().trim().min(1).optional(),
  itemName: z.string().trim().min(1).optional(),
  amountInr: z.number().positive().optional(),
  paymentMethod: PaymentMethodSchema.optional(),
  reasonCode: ReasonCodeSchema.default('not_received'),
  phase: CasePhaseSchema.default('refund'),
  breakType: BreakTypeSchema.optional(),
  initialEvidenceText: z.string().optional(),
  signals: z
    .object({
      sellerMarkedPaid: z.boolean().optional(),
      railRef: z.string().nullable().optional(),
      gatewayQueuedHours: z.number().optional(),
      captureCount: z.number().optional(),
      issuingBankCredited: z.boolean().optional(),
      ruleContextKnown: z.boolean().optional(),
    })
    .optional(),
  counterparties: z
    .object({
      marketplace: CounterpartySpecSchema,
      seller: CounterpartySpecSchema,
      gateway: CounterpartySpecSchema,
      acquiringBank: CounterpartySpecSchema,
      issuingBank: CounterpartySpecSchema,
    })
    .optional(),
});

export const WidgetTokenBodySchema = z.object({
  caseId: z.string().trim().min(1),
  customerId: z.string().trim().min(1).optional(),
});

export const SessionAliasBodySchema = z.object({
  caseId: z.string().trim().min(1).optional(),
  orderId: z.string().trim().min(1).optional(),
  customerId: z.string().trim().min(1).optional(),
}).refine((v) => Boolean(v.caseId || v.orderId), {
  message: 'Either caseId or orderId is required.',
});

export const LegacyRefundBodySchema = z.object({
  orderId: z.string().trim().min(1),
  amount: z.number().finite().positive(),
  status: z.string().trim().min(1),
  bankReference: z.string().optional(),
});

export const EmbedEvidenceBodySchema = z.object({
  type: z.enum(['bank_sms', 'return_photo']),
  text: z.string().optional(),
  imageBase64: z.string().optional(),
  mimeType: z.string().optional(),
  fileName: z.string().optional(),
});

export const ConsoleEscalateBodySchema = z.object({
  note: z.string().optional(),
  expectedVersion: z.number().int().positive().optional(),
});

export const ConsoleConfirmCreditBodySchema = z.object({
  utr: z.string().trim().min(1),
  expectedVersion: z.number().int().positive().optional(),
});

export const ConsoleRequestEvidenceBodySchema = z.object({
  evidenceType: z.enum(['bank_sms', 'return_photo']),
  promptNote: z.string().trim().min(1),
  expectedVersion: z.number().int().positive().optional(),
});

export const ConsoleSetDeadlineBodySchema = z.object({
  deadlineAt: z.string().nullable(),
  reason: z.string().optional(),
  expectedVersion: z.number().int().positive().optional(),
});

export const ConsoleWidgetTokenBodySchema = z.object({
  caseId: z.string().trim().min(1),
});

export const ConsoleAdvanceClockBodySchema = z.object({
  hours: z.number().finite().positive().max(720),
});

import type {
  BreakType,
  CaseStatus,
  EventLogEntry,
  EvidenceItem,
  PartyId,
  PartyRecord,
  RefundCase,
  RuleMatch,
  ThreeStateLedger,
} from './dueback-engine';

export type PaymentMethod = 'upi' | 'card' | 'netbanking' | 'wallet' | 'cod';

export type ReasonCode =
  | 'defective'
  | 'not_as_described'
  | 'wrong_item'
  | 'not_received'
  | 'changed_mind';

export type CasePhase = 'return' | 'refund';

export type CaseBreakType = BreakType | 'none';

export type RiskTier =
  | 'TRUSTED'
  | 'WATCH'
  | 'REVIEW_REQUIRED'
  | 'INSUFFICIENT_HISTORY';

export interface CaseRuleMatch extends Omit<RuleMatch, 'breakType' | 'holdingParty'> {
  breakType: CaseBreakType;
  holdingParty: PartyId | null;
}

export interface CaseEvent extends EventLogEntry {
  caseId: string;
  seq?: number;
  metadata?: Record<string, unknown>;
}

export interface Case extends Omit<RefundCase, 'ruleMatch' | 'eventLog'> {
  marketplaceId: string;
  customerId: string;
  customerName: string;
  sellerId: string;
  sellerName: string;
  productId: string;
  paymentMethod: PaymentMethod;
  reasonCode: ReasonCode;
  phase: CasePhase;
  deadlineAt: string | null;
  version: number;
  updatedAt: string;
  ruleMatch: CaseRuleMatch;
  eventLog: CaseEvent[];
}

export interface Product {
  id: string;
  title: string;
  description: string;
  category: string;
  brand: string;
  priceInr: number;
  imageUrls: string[];
  attributes: Record<string, string | number | boolean>;
}

export interface Order {
  id: string;
  marketplaceId: string;
  customerId: string;
  customerName: string;
  customerEmail?: string;
  sellerId: string;
  sellerName: string;
  productId: string;
  itemName: string;
  amountInr: number;
  paymentMethod: PaymentMethod;
  status:
    | 'placed'
    | 'shipped'
    | 'delivered'
    | 'cancelled'
    | 'return_requested'
    | 'refund_initiated';
  placedAt: string;
  deliveredAt?: string;
  gatewayName?: string;
  acquiringBankName?: string;
  issuingBankName?: string;
}

export type EvidenceInputType = 'bank_sms' | 'return_photo';

export type EvidenceSignal =
  | 'credit_confirmed'
  | 'debit_present'
  | 'photo_match'
  | 'photo_mismatch'
  | 'unknown';

export interface EvidenceAnalyzeInput {
  caseId: string;
  type: EvidenceInputType;
  text?: string;
  imageBase64?: string;
  mimeType?: string;
  fileName?: string;
  expectedAmountInr?: number;
  product?: Pick<Product, 'id' | 'title' | 'description' | 'category' | 'brand' | 'attributes'>;
  reasonCode?: ReasonCode;
}

export interface EvidenceResult {
  evidenceId: string;
  caseId: string;
  type: EvidenceInputType;
  extractedRef?: string;
  extractedAmountInr?: number;
  signal: EvidenceSignal;
  confidence: number;
  summary: string;
  matchedProductAttributes?: string[];
  discrepancies?: string[];
  provider: 'fixtures' | 'gemini';
  model?: string;
  analyzedAt: string;
  rawExcerpt?: string;
}

export interface RiskRow {
  id: string;
  name: string;
  type: 'customer' | 'seller';
  tier: RiskTier;
  score: number;
  orders90: number;
  refunds90: number;
  reasons: string[];
}

/* ── API Request / Response Contracts ───────────────────────────────────── */

export interface ApiErrorBody {
  code: string;
  message: string;
}

export interface ApiErrorResponse {
  error: ApiErrorBody;
}

export type ConsoleCasesFilter = 'stuck' | 'overdue' | 'resolved';

export type ProductSyncRequest = Product[];

export interface ProductSyncResponse {
  syncedCount: number;
  productIds: string[];
}

export interface CreateOrderRequest {
  order: Order;
}

export interface CreateOrderResponse {
  ok: true;
  order: Order;
}

export interface CreateCaseRequest {
  orderId: string;
  marketplaceId: string;
  customerId?: string;
  customerName?: string;
  customerEmail?: string;
  sellerId?: string;
  sellerName?: string;
  productId?: string;
  itemName?: string;
  amountInr?: number;
  paymentMethod?: PaymentMethod;
  reasonCode: ReasonCode;
  phase?: CasePhase;
  initialEvidenceText?: string;
  parties?: PartyRecord[];
  threeStates?: ThreeStateLedger;
  evidence?: EvidenceItem[];
}

export interface CaseResponse {
  ok: true;
  case: Case;
}

export interface CaseListResponse {
  ok: true;
  cases: Case[];
  total: number;
  serverTime: string;
}

export interface WidgetTokenRequest {
  caseId: string;
  customerId?: string;
}

export interface WidgetTokenResponse {
  ok: true;
  caseId: string;
  token: string;
  expiresAt: string;
  embedUrl: string;
}

export interface WidgetJwtClaims {
  caseId: string;
  customerId: string;
  marketplaceId: string;
  exp: number;
}

export interface EmbedEvidenceRequest {
  type: EvidenceInputType;
  text?: string;
  imageBase64?: string;
  mimeType?: string;
  fileName?: string;
}

export interface EmbedEvidenceResponse {
  case: Case;
  evidence: EvidenceResult;
}

export interface ConsoleConfirmCreditRequest {
  utr: string;
}

export interface ConsoleEscalateRequest {
  note?: string;
}

export interface ConsoleRequestEvidenceRequest {
  evidenceType: EvidenceInputType;
  promptNote: string;
}

export interface ConsoleSetDeadlineRequest {
  deadlineAt: string | null;
  reason?: string;
}

export interface ConsoleAdvanceClockRequest {
  hours: number;
}

export interface RiskListResponse {
  ok: true;
  rows: RiskRow[];
}

export type { BreakType, CaseStatus, EvidenceItem, PartyId, PartyRecord, ThreeStateLedger };

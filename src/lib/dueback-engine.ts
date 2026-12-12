/*
 * Dueback Deterministic Case & Rules Engine
 *
 * Principle (§8 of Project Brief):
 * "Deterministic. Rules and reference matching decide whether money is owed and who holds it.
 *  An LLM never decides a financial outcome. AI is used only for document extraction and
 *  plain-language summarising. Each rule carries a source and an effective date, and when a
 *  rule is unclear the engine says it does not know instead of inventing a deadline."
 */

import type {
  Case,
  CaseBreakType,
  CaseEvent,
  CasePhase,
  CaseRuleMatch,
  PaymentMethod,
  ReasonCode,
} from './api-types';

export type PartyId =
  | 'marketplace'
  | 'seller'
  | 'gateway'
  | 'acquiring_bank'
  | 'issuing_bank';

export type BreakType =
  | 'paid_not_credited'
  | 'no_reference'
  | 'stuck_settlement'
  | 'duplicate_debit';

export type CaseStatus =
  | 'opened'
  | 'break_detected'
  | 'escalated'
  | 'awaiting_credit'
  | 'resolved'
  | 'closed_unresolved';

export type ThreeStateStage = 'initiated' | 'processed' | 'credited';

export interface ThreeStateLedger {
  initiated: { done: boolean; timestamp?: string; note: string };
  processed: { done: boolean; timestamp?: string; note: string };
  credited: { done: boolean; timestamp?: string; note: string };
}

export interface PartyRecord {
  party: PartyId;
  name: string;
  isSimulated: boolean;
  claim: string;
  referenceCode?: string;
  timestamp: string;
  proofStrength: 'verified' | 'partial' | 'contradiction' | 'missing';
}

export interface EvidenceItem {
  id: string;
  sourceParty: PartyId | 'customer';
  type:
    | 'order_record'
    | 'seller_webhook'
    | 'gateway_settlement'
    | 'bank_sms'
    | 'bank_statement'
    | 'return_photo';
  title: string;
  rawSnippet: string;
  extractedRef?: string;
  extractedAmountInr?: number;
  timestamp: string;
  confidence: number; // 0..1 extraction confidence
  verifiedByRules: boolean;
}

export interface RuleMatch {
  ruleId: string;
  version: string;
  effectiveDate: string;
  sourceCitation: string;
  breakType: BreakType;
  holdingParty: PartyId;
  contradictionSummary: string;
  deadlineHours: number | null; // null when rule is unclear — never invented
  unclearReason?: string;
}

export interface EscalationDraft {
  recipientParty: PartyId;
  recipientDesk: string;
  subject: string;
  body: string;
  requiredAttachments: string[];
  deadlineLabel: string;
  sentAt?: string;
}

export interface EventLogEntry {
  id: string;
  timestamp: string;
  actor: 'rules_engine' | 'customer' | 'seller' | 'support_agent' | 'gateway_mock' | 'bank_mock' | 'ai_extractor';
  action: string;
  detail: string;
  ruleId?: string;
}

export interface RefundCase {
  id: string;
  orderId: string;
  customerName: string;
  customerEmail: string;
  itemName: string;
  amountInr: number;
  createdAt: string;
  daysElapsed: number;
  status: CaseStatus;
  overdue: boolean;
  threeStates: ThreeStateLedger;
  parties: PartyRecord[];
  evidence: EvidenceItem[];
  ruleMatch: RuleMatch;
  escalation: EscalationDraft;
  plainLanguageSummary: string;
  eventLog: EventLogEntry[];
}

export const PARTY_META: Record<PartyId, { label: string; shortLabel: string }> = {
  marketplace: { label: 'Marketplace', shortLabel: 'Marketplace' },
  seller: { label: 'Seller', shortLabel: 'Seller' },
  gateway: { label: 'Payment Gateway', shortLabel: 'Gateway' },
  acquiring_bank: { label: 'Acquiring Bank', shortLabel: 'Acq. Bank' },
  issuing_bank: { label: 'Issuing Bank', shortLabel: 'Issuing Bank' },
};

export const BREAK_META: Record<
  BreakType,
  { label: string; shortTitle: string; summary: string; ruleId: string }
> = {
  paid_not_credited: {
    label: 'Break #4 · Paid, not credited',
    shortTitle: 'Paid, not credited',
    summary: 'Refund marked paid, but the UTR is wrong, missing, or absent at the issuing bank.',
    ruleId: 'RULE-PNC-04',
  },
  no_reference: {
    label: 'Break #2 · No reference',
    shortTitle: 'No reference',
    summary: 'Seller marked refund processed, but zero UTR or RRN exists to prove rail hand-off.',
    ruleId: 'RULE-NOREF-02',
  },
  stuck_settlement: {
    label: 'Break #3 · Stuck settlement',
    shortTitle: 'Stuck settlement',
    summary: 'Gateway holds the refund instruction past its own settlement window.',
    ruleId: 'RULE-STUCK-03',
  },
  duplicate_debit: {
    label: 'Break #1 · Duplicate debit',
    shortTitle: 'Duplicate debit',
    summary: 'Payment captured twice for one order; one refund issued, second debit remains unrefunded.',
    ruleId: 'RULE-DUP-01',
  },
};

export const STATUS_LABELS: Record<CaseStatus, string> = {
  opened: 'Case Opened',
  break_detected: 'Break Detected',
  escalated: 'Escalated with Deadline',
  awaiting_credit: 'Awaiting Bank Credit',
  resolved: 'Resolved · Credit Confirmed',
  closed_unresolved: 'Closed Unresolved',
};

export function formatInr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Deterministic evidence extractor (simulates extraction & summarisation queue).
 * Extracts UTR/RRN patterns, INR amounts, and credit/debit phrasing without making financial decisions.
 */
export function extractEvidenceFromText(rawText: string): {
  extractedRef?: string;
  extractedAmountInr?: number;
  signal: 'credit_confirmed' | 'debit_present' | 'unknown';
  confidence: number;
  summary: string;
} {
  const cleaned = rawText.trim();
  const utrMatch = cleaned.match(/\b(?:UTR|RRN|REF)[:\s#-]*([A-Z0-9]{8,22})\b/i);
  const digit12Match = cleaned.match(/\b(\d{12,16})\b/);
  const extractedRef = utrMatch?.[1]?.toUpperCase() ?? digit12Match?.[1];

  const amtMatch = cleaned.match(/(?:Rs\.?|INR|₹)\s*([0-9,]+(?:\.\d{1,2})?)/i);
  const extractedAmountInr = amtMatch
    ? Math.round(parseFloat(amtMatch[1].replace(/,/g, '')))
    : undefined;

  const hasCredit = /\b(credited|credit|received|deposited|cr\b)/i.test(cleaned);
  const hasDebit = /\b(debited|debit|deducted|paid|dr\b)/i.test(cleaned);

  const signal = hasCredit ? 'credit_confirmed' : hasDebit ? 'debit_present' : 'unknown';
  const confidence =
    (extractedRef ? 0.45 : 0.15) + (extractedAmountInr ? 0.35 : 0.1) + (signal !== 'unknown' ? 0.16 : 0.05);

  const summaryParts = [];
  if (extractedAmountInr) summaryParts.push(`Extracted amount ${formatInr(extractedAmountInr)}`);
  if (extractedRef) summaryParts.push(`reference ${extractedRef}`);
  if (signal === 'credit_confirmed') summaryParts.push('credit phrasing present');
  else if (signal === 'debit_present') summaryParts.push('debit entry only — no credit found');
  else summaryParts.push('no credit settlement wording detected');

  return {
    extractedRef,
    extractedAmountInr,
    signal,
    confidence: Math.min(0.98, Number(confidence.toFixed(2))),
    summary: summaryParts.join(' · '),
  };
}

/**
 * Deterministic reference validator:
 * Standard NPCI/IMPS/NEFT UTRs in Indian rails are 12+ alphanumeric characters (e.g. 12-digit RRN/UTR or 16-22 char NEFT UTR).
 */
export function isValidBankUtr(ref?: string): boolean {
  if (!ref) return false;
  return /^[A-Z0-9]{12,22}$/.test(ref.trim().toUpperCase());
}

export function normalizeBankRef(ref: string): string {
  return ref.replace(/\s+/g, '').toUpperCase();
}

export interface CreditProofCheckResult {
  ok: boolean;
  utr?: string;
  note?: string;
  message: string;
}

/**
 * Strict deterministic credit proof check:
 * 1. Seller's bank reference must exist.
 * 2. Customer's UTR must be valid (12-22 chars) and match seller's reference (ignoring case & spaces).
 * 3. If SMS contains an amount, it must equal expectedAmount; if no amount is present, accept with "Amount not checked".
 */
export function verifyCreditProofAgainstRefund(params: {
  rawInput: string;
  sellerReference?: string;
  expectedAmount: number;
}): CreditProofCheckResult {
  const sellerRef = params.sellerReference?.trim();
  if (!sellerRef) {
    return {
      ok: false,
      message:
        'The seller has not added a bank reference yet. Wait for the seller to mark it processed first.',
    };
  }

  const trimmed = params.rawInput.trim();
  if (!trimmed) {
    return {
      ok: false,
      message: 'Please paste your bank SMS or a 12–22 character UTR.',
    };
  }

  const extracted = extractEvidenceFromText(trimmed);
  const compactInput = normalizeBankRef(trimmed);
  const bareUtr = /^[A-Z0-9]{12,22}$/.test(compactInput) ? compactInput : undefined;
  const fullPrefixMatch = trimmed.match(/\b((?:UTR|RRN)\s*[A-Z0-9]{8,20})\b/i);
  const fullPrefixNorm = fullPrefixMatch ? normalizeBankRef(fullPrefixMatch[1]) : undefined;

  const normSeller = normalizeBankRef(sellerRef);
  const rawCandidate = extracted.extractedRef
    ? normalizeBankRef(extracted.extractedRef)
    : bareUtr;

  // Prefer the prefixed form if seller included UTR/RRN prefix (e.g. UTR40912883001)
  const candidateUtr =
    fullPrefixNorm && fullPrefixNorm === normSeller
      ? fullPrefixNorm
      : fullPrefixNorm && isValidBankUtr(fullPrefixNorm) && !isValidBankUtr(rawCandidate)
        ? fullPrefixNorm
        : rawCandidate;

  if (extracted.signal === 'debit_present' && !bareUtr) {
    return {
      ok: false,
      message:
        'This looks like a debit entry, not a credit confirmation. Status remains Claimed.',
    };
  }

  if (!isValidBankUtr(candidateUtr) || !candidateUtr) {
    return {
      ok: false,
      message:
        'No valid 12–22 character credit UTR/RRN found. Status remains Claimed.',
    };
  }

  const refsMatch =
    candidateUtr === normSeller ||
    `UTR${candidateUtr}` === normSeller ||
    candidateUtr === `UTR${normSeller}` ||
    `RRN${candidateUtr}` === normSeller ||
    candidateUtr === `RRN${normSeller}`;

  if (!refsMatch) {
    return {
      ok: false,
      message: 'This reference does not match what the seller reported',
    };
  }

  if (extracted.extractedAmountInr !== undefined) {
    if (extracted.extractedAmountInr !== params.expectedAmount) {
      return {
        ok: false,
        message: 'The amount does not match',
      };
    }
    return {
      ok: true,
      utr: candidateUtr,
      message: `Credit confirmed via UTR ${candidateUtr}.`,
    };
  }

  return {
    ok: true,
    utr: candidateUtr,
    note: 'Amount not checked',
    message: `Credit confirmed via UTR ${candidateUtr} (Amount not checked).`,
  };
}

/**
 * Official scale & transparent pilot targets from Project Brief (§2, §13, §15).
 */
export const BRIEF_FACTS = {
  nchTotalCrore: 'Rs 105+ crore',
  nchGrievances: '1,66,189',
  nchEcommerceCrore: 'Rs 74+ crore',
  nchWindow: '25 April 2025 – 31 July 2026',
  nchSource: 'Department of Consumer Affairs · Press Information Bureau, 9 September 2026',
  pricingHypothesis: [
    {
      tier: 'Small Seller',
      range: 'Rs 4,999 – Rs 9,999 / mo',
      note: 'Pricing hypothesis for design-partner testing; not validated.',
    },
    {
      tier: 'High-Volume Merchant',
      range: 'Rs 20,000 – Rs 50,000 / mo',
      note: 'Priced against support minutes saved & NCH escalations avoided.',
    },
    {
      tier: 'Marketplace & API',
      range: 'On contract',
      note: 'Per-resolution or subscription alongside existing helpdesk.',
    },
  ],
  pilotMetrics: [
    { name: 'Verified resolution rate', measure: 'Closed on confirmed credit vs baseline' },
    { name: 'Median time to resolution', measure: 'Hours from opened to confirmed credit' },
    { name: 'Agent minutes per case', measure: 'Measured against merchant helpdesk baseline' },
    { name: 'Repeat contact rate', measure: 'Follow-up tickets eliminated by live status' },
    { name: 'Overdue case rate', measure: 'Escalations crossing statutory party deadlines' },
  ],
};

/**
 * Synthetic sample cases (all entities use .example domains and simulated rail labels).
 */
export function createInitialCases(): RefundCase[] {
  return [
    {
      id: 'RF-2026-4999',
      orderId: 'ORD-88412',
      customerName: 'Ananya Deshmukh',
      customerEmail: 'ananya.d@customer.example',
      itemName: 'Handloom Brass Desk Lamp',
      amountInr: 4999,
      createdAt: '2026-12-04T10:14:00+05:30',
      daysElapsed: 7,
      status: 'break_detected',
      overdue: false,
      threeStates: {
        initiated: {
          done: true,
          timestamp: '04 Dec, 10:14 IST',
          note: 'Cancellation confirmed on BazaarNorth.example; Rs 4,999 refund opened.',
        },
        processed: {
          done: true,
          timestamp: '05 Dec, 14:22 IST',
          note: 'Seller & gateway marked refund Paid with short code UTR40912883.',
        },
        credited: {
          done: false,
          note: 'Zero matching credit posted in Deccan Citizen Bank ledger after T+5 days.',
        },
      },
      parties: [
        {
          party: 'marketplace',
          name: 'BazaarNorth.example',
          isSimulated: false,
          claim: 'Order #ORD-88412 cancelled before dispatch. Refund request handed to seller.',
          referenceCode: 'ORD-88412',
          timestamp: '04 Dec, 10:14 IST',
          proofStrength: 'verified',
        },
        {
          party: 'seller',
          name: 'Kaveri Studio.example',
          isSimulated: false,
          claim: 'Refund marked Paid on merchant portal.',
          referenceCode: 'UTR40912883',
          timestamp: '05 Dec, 11:05 IST',
          proofStrength: 'partial',
        },
        {
          party: 'gateway',
          name: 'PayBridge Rail (Simulated)',
          isSimulated: true,
          claim: 'Settlement batch PBG-9921 dispatched to acquiring partner.',
          referenceCode: 'PBG-9921-RF',
          timestamp: '05 Dec, 14:22 IST',
          proofStrength: 'partial',
        },
        {
          party: 'acquiring_bank',
          name: 'Indus Merchant Bank (Simulated)',
          isSimulated: true,
          claim: 'Batch file acknowledged; outbound NPCI UTR not returned to merchant.',
          referenceCode: 'PENDING-UTR',
          timestamp: '06 Dec, 09:30 IST',
          proofStrength: 'contradiction',
        },
        {
          party: 'issuing_bank',
          name: 'Deccan Citizen Bank (Simulated)',
          isSimulated: true,
          claim: 'No inward credit of Rs 4,999 matching reference UTR40912883.',
          timestamp: '11 Dec, 12:00 IST',
          proofStrength: 'missing',
        },
      ],
      evidence: [
        {
          id: 'EV-4999-1',
          sourceParty: 'marketplace',
          type: 'order_record',
          title: 'Marketplace Cancellation Receipt',
          rawSnippet: 'Order #ORD-88412 cancelled pre-ship · Refund authorised for Rs 4,999',
          extractedRef: 'ORD-88412',
          extractedAmountInr: 4999,
          timestamp: '04 Dec, 10:14 IST',
          confidence: 0.99,
          verifiedByRules: true,
        },
        {
          id: 'EV-4999-2',
          sourceParty: 'seller',
          type: 'seller_webhook',
          title: 'Seller Refund Paid Webhook',
          rawSnippet: 'Status=PAID, ref=UTR40912883 (11 chars — truncated, missing 12+ digit NPCI tail)',
          extractedRef: 'UTR40912883',
          extractedAmountInr: 4999,
          timestamp: '05 Dec, 11:05 IST',
          confidence: 0.88,
          verifiedByRules: false,
        },
        {
          id: 'EV-4999-3',
          sourceParty: 'customer',
          type: 'bank_statement',
          title: 'Customer Bank Statement Extract (04–11 Dec)',
          rawSnippet: '01 Dec DR Rs 4,999.00 BAZAARNORTH · 04–11 Dec: 0 CR entries for Rs 4,999',
          extractedAmountInr: 4999,
          timestamp: '11 Dec, 09:42 IST',
          confidence: 0.96,
          verifiedByRules: true,
        },
      ],
      ruleMatch: {
        ruleId: 'RULE-PNC-04',
        version: 'v2.1',
        effectiveDate: '2026-04-01',
        sourceCitation: 'RBI Harmonised TAT for Failed Transactions · E-Commerce Settlement Schedule',
        breakType: 'paid_not_credited',
        holdingParty: 'acquiring_bank',
        contradictionSummary:
          'Seller and gateway report Paid with 11-character reference UTR40912883, which fails 12-digit NPCI UTR validation and has zero credit match at Deccan Citizen Bank after 7 days.',
        deadlineHours: 48,
      },
      escalation: {
        recipientParty: 'acquiring_bank',
        recipientDesk: 'Indus Merchant Bank Nodal & PayBridge Settlement Desk',
        subject: 'Action Required [48h SLA]: Uncredited Refund Rs 4,999 · Order #ORD-88412 · Invalid Ref UTR40912883',
        body: `To: Indus Merchant Bank Merchant Settlement & PayBridge Rail Reconciliation Desk\n\nCase File: #RF-2026-4999 | Order: #ORD-88412 | Amount: Rs 4,999\nRule Triggered: RULE-PNC-04 (v2.1, effective 2026-04-01)\n\nFindings:\n1. BazaarNorth.example confirmed cancellation on 04 Dec 2026.\n2. Seller supplied truncated code UTR40912883 alongside gateway batch PBG-9921-RF.\n3. Issuing bank ledger (Deccan Citizen Bank) shows zero inward credit through 11 Dec 2026 (T+7).\n\nRequired Action within 48 hours:\nRelease the held settlement or supply a verified 12-to-22 character NPCI UTR/RRN confirming credit to the customer account.`,
        requiredAttachments: [
          'Order cancellation receipt (ORD-88412)',
          'Gateway batch export (PBG-9921-RF)',
          'Customer bank statement extract (04–11 Dec)',
        ],
        deadlineLabel: '48 hours · Demo TAT elapsed',
      },
      plainLanguageSummary:
        'Your Rs 4,999 refund was marked paid by the seller on 5 Dec, but the reference code is incomplete and never reached your bank. The funds remain between the payment gateway and acquiring bank.',
      eventLog: [
        {
          id: 'LOG-1',
          timestamp: '04 Dec, 10:14 IST',
          actor: 'customer',
          action: 'Case Opened',
          detail: 'Refund not received after cancellation of Order #ORD-88412 (Rs 4,999).',
        },
        {
          id: 'LOG-2',
          timestamp: '11 Dec, 09:42 IST',
          actor: 'customer',
          action: 'Evidence Verified',
          detail: 'Bank statement extract parsed: Rs 4,999 original debit confirmed, 0 credit entries.',
        },
        {
          id: 'LOG-3',
          timestamp: '11 Dec, 09:43 IST',
          actor: 'rules_engine',
          action: 'Break Detected · Paid, not credited',
          detail: 'Fired RULE-PNC-04 (v2.1): Ref UTR40912883 failed 12-char UTR check; acquiring bank flagged.',
          ruleId: 'RULE-PNC-04',
        },
      ],
    },
    {
      id: 'RF-2026-4812',
      orderId: 'ORD-87104',
      customerName: 'Rohan Kulkarni',
      customerEmail: 'rohan.k@customer.example',
      itemName: 'Modular Mechanical Keyboard',
      amountInr: 8490,
      createdAt: '2026-12-06T16:20:00+05:30',
      daysElapsed: 5,
      status: 'escalated',
      overdue: true,
      threeStates: {
        initiated: { done: true, timestamp: '06 Dec, 16:20 IST', note: 'Return picked up and verified.' },
        processed: {
          done: true,
          timestamp: '07 Dec, 12:00 IST',
          note: 'Seller marked refund processed internally without generating rail UTR.',
        },
        credited: { done: false, note: 'Awaiting proof of rail submission.' },
      },
      parties: [
        {
          party: 'marketplace',
          name: 'BazaarNorth.example',
          isSimulated: false,
          claim: 'Return inspected; refund obligation active.',
          referenceCode: 'ORD-87104',
          timestamp: '06 Dec, 16:20 IST',
          proofStrength: 'verified',
        },
        {
          party: 'seller',
          name: 'Veda Peripherals.example',
          isSimulated: false,
          claim: 'Marked "Refund Processed" in seller ERP; no UTR or RRN attached.',
          timestamp: '07 Dec, 12:00 IST',
          proofStrength: 'contradiction',
        },
        {
          party: 'gateway',
          name: 'RazorRail Mock (Simulated)',
          isSimulated: true,
          claim: 'No refund API call received for ORD-87104.',
          timestamp: '11 Dec, 11:00 IST',
          proofStrength: 'missing',
        },
        {
          party: 'acquiring_bank',
          name: 'Coastal Merchant Bank (Simulated)',
          isSimulated: true,
          claim: 'No instruction received.',
          timestamp: '11 Dec, 11:00 IST',
          proofStrength: 'missing',
        },
        {
          party: 'issuing_bank',
          name: 'Metro Union Bank (Simulated)',
          isSimulated: true,
          claim: 'No credit received.',
          timestamp: '11 Dec, 11:00 IST',
          proofStrength: 'missing',
        },
      ],
      evidence: [
        {
          id: 'EV-4812-1',
          sourceParty: 'seller',
          type: 'seller_webhook',
          title: 'Seller ERP Status Update',
          rawSnippet: 'status=PROCESSED · transaction_ref=null',
          extractedAmountInr: 8490,
          timestamp: '07 Dec, 12:00 IST',
          confidence: 0.94,
          verifiedByRules: false,
        },
      ],
      ruleMatch: {
        ruleId: 'RULE-NOREF-02',
        version: 'v1.8',
        effectiveDate: '2026-01-15',
        sourceCitation: 'Marketplace Seller SLA §4.2 · Mandatory Rail Reference Policy',
        breakType: 'no_reference',
        holdingParty: 'seller',
        contradictionSummary:
          'Seller claims refund processed, but gateway rail received zero API calls and no UTR/RRN exists.',
        deadlineHours: 24,
      },
      escalation: {
        recipientParty: 'seller',
        recipientDesk: 'Veda Peripherals.example Finance Operations',
        subject: 'OVERDUE [24h SLA]: Missing UTR/RRN for Order #ORD-87104 (Rs 8,490)',
        body: `To: Veda Peripherals.example Finance Ops\n\nRule RULE-NOREF-02 (v1.8) flagged Order #ORD-87104.\nRefund was marked processed on 07 Dec without a rail reference, and RazorRail Mock confirms zero refund instructions received.\n\nSubmit a valid gateway refund ID + UTR within 24 hours or marketplace escrow offset applies.`,
        requiredAttachments: ['Return pickup proof', 'Gateway zero-instruction log'],
        deadlineLabel: 'Overdue by 6 hours',
        sentAt: '09 Dec, 18:00 IST',
      },
      plainLanguageSummary:
        'The seller marked your Rs 8,490 refund as processed, but never submitted a payment reference to the gateway. Escalated to seller finance.',
      eventLog: [
        {
          id: 'LOG-4812-1',
          timestamp: '09 Dec, 17:45 IST',
          actor: 'rules_engine',
          action: 'Break Detected · No reference',
          detail: 'Fired RULE-NOREF-02: transaction_ref is null; gateway confirms zero instruction.',
          ruleId: 'RULE-NOREF-02',
        },
        {
          id: 'LOG-4812-2',
          timestamp: '09 Dec, 18:00 IST',
          actor: 'support_agent',
          action: 'Escalation Dispatched',
          detail: 'Sent 24h SLA notice to Veda Peripherals.example Finance Operations.',
        },
      ],
    },
    {
      id: 'RF-2026-4755',
      orderId: 'ORD-86590',
      customerName: 'Meera Nair',
      customerEmail: 'meera.n@customer.example',
      itemName: 'Ceramic Pour-Over Set',
      amountInr: 2350,
      createdAt: '2026-12-08T09:10:00+05:30',
      daysElapsed: 3,
      status: 'awaiting_credit',
      overdue: false,
      threeStates: {
        initiated: { done: true, timestamp: '08 Dec, 09:10 IST', note: 'Order cancelled at checkout timeout.' },
        processed: { done: true, timestamp: '08 Dec, 09:14 IST', note: 'Gateway created refund instruction RFND_77201.' },
        credited: { done: false, note: 'Held in gateway settlement queue past 48h T+2 window.' },
      },
      parties: [
        {
          party: 'marketplace',
          name: 'BazaarNorth.example',
          isSimulated: false,
          claim: 'Auto-cancelled at payment timeout.',
          referenceCode: 'ORD-86590',
          timestamp: '08 Dec, 09:10 IST',
          proofStrength: 'verified',
        },
        {
          party: 'seller',
          name: 'Kiln & Clay.example',
          isSimulated: false,
          claim: 'Order never captured by merchant.',
          timestamp: '08 Dec, 09:11 IST',
          proofStrength: 'verified',
        },
        {
          party: 'gateway',
          name: 'PayBridge Rail (Simulated)',
          isSimulated: true,
          claim: 'Refund queued in settlement batch #77201 (75 hours elapsed; 48h SLA breached).',
          referenceCode: 'RFND_77201',
          timestamp: '08 Dec, 09:14 IST',
          proofStrength: 'contradiction',
        },
        {
          party: 'acquiring_bank',
          name: 'Indus Merchant Bank (Simulated)',
          isSimulated: true,
          claim: 'Settlement batch #77201 not yet released by gateway.',
          timestamp: '11 Dec, 10:00 IST',
          proofStrength: 'missing',
        },
        {
          party: 'issuing_bank',
          name: 'South Malabar Bank (Simulated)',
          isSimulated: true,
          claim: 'Awaiting settlement credit.',
          timestamp: '11 Dec, 10:00 IST',
          proofStrength: 'missing',
        },
      ],
      evidence: [
        {
          id: 'EV-4755-1',
          sourceParty: 'gateway',
          type: 'gateway_settlement',
          title: 'Gateway Settlement Queue Snapshot',
          rawSnippet: 'refund_id=RFND_77201 · state=QUEUED_FOR_SETTLEMENT · age=75h (window=48h)',
          extractedRef: 'RFND_77201',
          extractedAmountInr: 2350,
          timestamp: '11 Dec, 10:00 IST',
          confidence: 0.99,
          verifiedByRules: true,
        },
      ],
      ruleMatch: {
        ruleId: 'RULE-STUCK-03',
        version: 'v2.0',
        effectiveDate: '2026-03-01',
        sourceCitation: 'Payment Aggregator Settlement SLA · T+2 Release Clause',
        breakType: 'stuck_settlement',
        holdingParty: 'gateway',
        contradictionSummary:
          'Gateway refund RFND_77201 has remained in QUEUED_FOR_SETTLEMENT for 75 hours, exceeding its 48-hour settlement window.',
        deadlineHours: 24,
      },
      escalation: {
        recipientParty: 'gateway',
        recipientDesk: 'PayBridge Rail Settlement Operations',
        subject: 'SLA Breach [24h Release]: Refund RFND_77201 Stuck in Settlement Queue (Rs 2,350)',
        body: `To: PayBridge Rail Settlement Ops\n\nRefund RFND_77201 for Rs 2,350 exceeded the 48h settlement window (currently 75h).\nRelease batch to Indus Merchant Bank and emit NPCI UTR within 24h.`,
        requiredAttachments: ['Gateway queue snapshot RFND_77201'],
        deadlineLabel: '18 hours remaining',
        sentAt: '11 Dec, 06:00 IST',
      },
      plainLanguageSummary:
        'Your Rs 2,350 refund is verified and sitting in the payment gateway’s settlement queue past its 48-hour window. Escalated to the gateway to release the batch.',
      eventLog: [
        {
          id: 'LOG-4755-1',
          timestamp: '11 Dec, 05:55 IST',
          actor: 'rules_engine',
          action: 'Break Detected · Stuck settlement',
          detail: 'Fired RULE-STUCK-03: Gateway age 75h > 48h window.',
          ruleId: 'RULE-STUCK-03',
        },
        {
          id: 'LOG-4755-2',
          timestamp: '11 Dec, 06:00 IST',
          actor: 'support_agent',
          action: 'Escalation Dispatched',
          detail: '24h release escalation sent to PayBridge Rail Settlement Operations.',
        },
      ],
    },
    {
      id: 'RF-2026-4602',
      orderId: 'ORD-85201',
      customerName: 'Vikramaditya Rao',
      customerEmail: 'vikram.r@customer.example',
      itemName: 'Noise-Isolating Studio Headphones',
      amountInr: 6200,
      createdAt: '2026-12-03T19:45:00+05:30',
      daysElapsed: 8,
      status: 'break_detected',
      overdue: false,
      threeStates: {
        initiated: { done: true, timestamp: '03 Dec, 19:50 IST', note: 'Customer reported two Rs 6,200 UPI debits for one order.' },
        processed: { done: true, timestamp: '04 Dec, 13:10 IST', note: 'One capture refunded (UTR 633890112450); second debit untouched.' },
        credited: { done: false, note: 'Rs 6,200 second debit still unrefunded.' },
      },
      parties: [
        {
          party: 'marketplace',
          name: 'BazaarNorth.example',
          isSimulated: false,
          claim: 'Single order #ORD-85201 valued at Rs 6,200.',
          referenceCode: 'ORD-85201',
          timestamp: '03 Dec, 19:45 IST',
          proofStrength: 'verified',
        },
        {
          party: 'seller',
          name: 'Acoustics Lab.example',
          isSimulated: false,
          claim: 'Received single order settlement of Rs 6,200.',
          timestamp: '04 Dec, 13:10 IST',
          proofStrength: 'verified',
        },
        {
          party: 'gateway',
          name: 'RazorRail Mock (Simulated)',
          isSimulated: true,
          claim: 'Two captures logged (CAP_118A, CAP_118B); only CAP_118A refunded.',
          referenceCode: 'CAP_118B',
          timestamp: '04 Dec, 13:10 IST',
          proofStrength: 'contradiction',
        },
        {
          party: 'acquiring_bank',
          name: 'Coastal Merchant Bank (Simulated)',
          isSimulated: true,
          claim: 'CAP_118B settled into pool suspense ledger.',
          timestamp: '04 Dec, 18:00 IST',
          proofStrength: 'partial',
        },
        {
          party: 'issuing_bank',
          name: 'Deccan Citizen Bank (Simulated)',
          isSimulated: true,
          claim: 'Two Rs 6,200 debits confirmed; one Rs 6,200 credit posted.',
          referenceCode: '633890112450',
          timestamp: '05 Dec, 10:00 IST',
          proofStrength: 'verified',
        },
      ],
      evidence: [
        {
          id: 'EV-4602-1',
          sourceParty: 'customer',
          type: 'bank_sms',
          title: 'Customer UPI Debit SMS Pair',
          rawSnippet: 'Debited Rs 6,200 twice (Ref 633781004411 & 633781004498). Refunded only 633890112450.',
          extractedRef: '633781004498',
          extractedAmountInr: 6200,
          timestamp: '03 Dec, 19:50 IST',
          confidence: 0.97,
          verifiedByRules: true,
        },
      ],
      ruleMatch: {
        ruleId: 'RULE-DUP-01',
        version: 'v1.5',
        effectiveDate: '2025-11-01',
        sourceCitation: 'NPCI UPI Duplicate Debit Auto-Reversal Directive',
        breakType: 'duplicate_debit',
        holdingParty: 'acquiring_bank',
        contradictionSummary:
          'Gateway logged two captures (CAP_118A, CAP_118B) against single order ORD-85201; only one capture was refunded, leaving Rs 6,200 in acquiring suspense.',
        deadlineHours: 48,
      },
      escalation: {
        recipientParty: 'acquiring_bank',
        recipientDesk: 'Coastal Merchant Bank & RazorRail Suspense Desk',
        subject: 'Duplicate Capture Reversal [48h SLA]: CAP_118B (Rs 6,200) · Order #ORD-85201',
        body: `To: Coastal Merchant Bank Reconciliation Desk\n\nOrder #ORD-85201 had a single order value of Rs 6,200 but two captures (CAP_118A refunded via UTR 633890112450; CAP_118B unrefunded).\nReverse duplicate capture CAP_118B within 48 hours.`,
        requiredAttachments: ['Gateway dual-capture log', 'Customer two-debit bank extract'],
        deadlineLabel: '48 hours SLA upon dispatch',
      },
      plainLanguageSummary:
        'Your account was debited twice for Rs 6,200 on one order. One Rs 6,200 refund was credited, and the second capture is traced to the acquiring bank suspense ledger.',
      eventLog: [
        {
          id: 'LOG-4602-1',
          timestamp: '03 Dec, 19:51 IST',
          actor: 'rules_engine',
          action: 'Break Detected · Duplicate debit',
          detail: 'Fired RULE-DUP-01: Two captures matched against single order total Rs 6,200.',
          ruleId: 'RULE-DUP-01',
        },
      ],
    },
    {
      id: 'RF-2026-4410',
      orderId: 'ORD-83910',
      customerName: 'Siddharth Verma',
      customerEmail: 'siddharth.v@customer.example',
      itemName: 'Merino Wool Travel Blanket',
      amountInr: 3150,
      createdAt: '2026-12-01T11:00:00+05:30',
      daysElapsed: 4,
      status: 'resolved',
      overdue: false,
      threeStates: {
        initiated: { done: true, timestamp: '01 Dec, 11:00 IST', note: 'Cancellation confirmed.' },
        processed: { done: true, timestamp: '03 Dec, 15:20 IST', note: 'Gateway issued UTR 633801945112 after escalation.' },
        credited: { done: true, timestamp: '05 Dec, 08:40 IST', note: 'Issuing bank confirmed Rs 3,150 credit.' },
      },
      parties: [
        {
          party: 'marketplace',
          name: 'BazaarNorth.example',
          isSimulated: false,
          claim: 'Cancelled.',
          referenceCode: 'ORD-83910',
          timestamp: '01 Dec, 11:00 IST',
          proofStrength: 'verified',
        },
        {
          party: 'seller',
          name: 'LoomHouse.example',
          isSimulated: false,
          claim: 'Refund settled.',
          referenceCode: '633801945112',
          timestamp: '03 Dec, 15:20 IST',
          proofStrength: 'verified',
        },
        {
          party: 'gateway',
          name: 'PayBridge Rail (Simulated)',
          isSimulated: true,
          claim: 'Settled with verified UTR 633801945112.',
          referenceCode: '633801945112',
          timestamp: '03 Dec, 15:20 IST',
          proofStrength: 'verified',
        },
        {
          party: 'acquiring_bank',
          name: 'Indus Merchant Bank (Simulated)',
          isSimulated: true,
          claim: 'Cleared.',
          referenceCode: '633801945112',
          timestamp: '04 Dec, 10:00 IST',
          proofStrength: 'verified',
        },
        {
          party: 'issuing_bank',
          name: 'Deccan Citizen Bank (Simulated)',
          isSimulated: true,
          claim: 'Credited Rs 3,150 via UTR 633801945112.',
          referenceCode: '633801945112',
          timestamp: '05 Dec, 08:40 IST',
          proofStrength: 'verified',
        },
      ],
      evidence: [
        {
          id: 'EV-4410-1',
          sourceParty: 'issuing_bank',
          type: 'bank_statement',
          title: 'Issuing Bank Credit Confirmation',
          rawSnippet: '05 Dec CR Rs 3,150.00 REF 633801945112 BAZAARNORTH REFUND',
          extractedRef: '633801945112',
          extractedAmountInr: 3150,
          timestamp: '05 Dec, 08:40 IST',
          confidence: 0.99,
          verifiedByRules: true,
        },
      ],
      ruleMatch: {
        ruleId: 'RULE-PNC-04',
        version: 'v2.1',
        effectiveDate: '2026-04-01',
        sourceCitation: 'RBI Harmonised TAT for Failed Transactions',
        breakType: 'paid_not_credited',
        holdingParty: 'issuing_bank',
        contradictionSummary: 'Resolved: Verified 12-digit UTR 633801945112 matched at issuing bank.',
        deadlineHours: 48,
      },
      escalation: {
        recipientParty: 'acquiring_bank',
        recipientDesk: 'Indus Merchant Bank Nodal Desk',
        subject: 'Resolved: Order #ORD-83910 (Rs 3,150)',
        body: 'Closed upon confirmed credit UTR 633801945112.',
        requiredAttachments: ['Issuing bank credit confirmation'],
        deadlineLabel: 'Closed on confirmed credit',
        sentAt: '03 Dec, 12:10 IST',
      },
      plainLanguageSummary:
        'Your Rs 3,150 refund was confirmed credited to Deccan Citizen Bank on 5 Dec under UTR 633801945112.',
      eventLog: [
        {
          id: 'LOG-4410-1',
          timestamp: '03 Dec, 12:10 IST',
          actor: 'support_agent',
          action: 'Escalation Dispatched',
          detail: 'Sent 48h SLA escalation to Indus Merchant Bank.',
        },
        {
          id: 'LOG-4410-2',
          timestamp: '05 Dec, 08:40 IST',
          actor: 'bank_mock',
          action: 'Credit Confirmed · Case Resolved',
          detail: 'UTR 633801945112 verified for Rs 3,150 at Deccan Citizen Bank.',
          ruleId: 'RULE-PNC-04',
        },
      ],
    },
  ];
}

/* ───────────────────────────────────────────────────────────────────────────
 * Pure, Server-Safe Case Engine: (case, input, now) => { case, events, ... }
 * Zero browser globals (window, localStorage, React).
 * ─────────────────────────────────────────────────────────────────────────── */

export const PAYMENT_METHOD_DEADLINE_DAYS: Record<PaymentMethod, number> = {
  wallet: 1,
  upi: 2,
  netbanking: 5,
  card: 7,
  cod: 7,
};

export interface CounterpartySpec {
  id?: string;
  name: string;
  isSimulated?: boolean;
}

export interface CounterpartiesInput {
  marketplace: CounterpartySpec;
  seller: CounterpartySpec;
  gateway: CounterpartySpec;
  acquiringBank: CounterpartySpec;
  issuingBank: CounterpartySpec;
}

export interface CaseRuleSignals {
  sellerMarkedPaid?: boolean;
  railRef?: string | null;
  gatewayQueuedHours?: number;
  captureCount?: number;
  issuingBankCredited?: boolean;
  ruleContextKnown?: boolean;
}

export interface CreateCaseInput {
  id?: string;
  orderId: string;
  marketplaceId: string;
  customerId: string;
  customerName: string;
  customerEmail?: string;
  sellerId: string;
  sellerName?: string;
  productId: string;
  itemName: string;
  amountInr: number;
  paymentMethod: PaymentMethod;
  reasonCode: ReasonCode;
  phase?: CasePhase;
  counterparties: CounterpartiesInput;
  breakType?: CaseBreakType | string;
  signals?: CaseRuleSignals;
  evidenceText?: string;
}

export type BankDirection = 'credit' | 'debit' | 'unknown';
export type EvidenceBankSignal = 'credit_confirmed' | 'debit_present' | 'unknown';

export function mapBankDirection(d: BankDirection): EvidenceBankSignal {
  if (d === 'credit') return 'credit_confirmed';
  if (d === 'debit') return 'debit_present';
  return 'unknown';
}

export function unmapBankDirection(
  signal: EvidenceBankSignal | 'photo_match' | 'photo_mismatch'
): BankDirection {
  if (signal === 'credit_confirmed') return 'credit';
  if (signal === 'debit_present') return 'debit';
  return 'unknown';
}

export interface PhotoEvidenceInput {
  sameProductLikelihood: number;
  brandMatch?: boolean;
  colorMatch?: boolean;
  modelMatch?: boolean;
}

export interface ApplyEvidenceInput {
  type?: 'bank_sms' | 'bank_statement' | 'return_photo';
  sourceLabel?: string;
  text?: string;
  fileName?: string;
  extractedRef?: string;
  extractedAmountInr?: number;
  direction?: BankDirection;
  signal?: 'credit_confirmed' | 'debit_present' | 'photo_match' | 'photo_mismatch' | 'unknown';
  confidence?: number;
  sameProductLikelihood?: number;
  modelMatch?: boolean;
  photo?: PhotoEvidenceInput;
}

export interface EscalateInput {
  note?: string;
  recipientDesk?: string;
}

export interface ConfirmCreditInput {
  utr: string;
  actor?: EventLogEntry['actor'];
}

export interface MarkOverdueInput {
  reason?: string;
}

export interface CloseUnresolvedInput {
  reason: string;
  actor?: EventLogEntry['actor'];
}

export interface EngineOutcome {
  case: Case;
  events: CaseEvent[];
  ok: boolean;
  message: string;
  code?: string;
  autoResolved?: boolean;
}

const RULE_TABLE: Record<
  BreakType,
  {
    ruleId: string;
    version: string;
    effectiveDate: string;
    sourceCitation: string;
    holdingParty: PartyId;
    contradictionSummary: string;
    deadlineHours: number;
  }
> = {
  paid_not_credited: {
    ruleId: 'RULE-PNC-04',
    version: 'v2.1',
    effectiveDate: '2026-04-01',
    sourceCitation: 'RBI Harmonised TAT for Failed Transactions · E-Commerce Settlement Schedule',
    holdingParty: 'acquiring_bank',
    contradictionSummary:
      'Seller marked refund paid, but valid 12+ digit UTR credit is absent at issuing bank.',
    deadlineHours: 48,
  },
  no_reference: {
    ruleId: 'RULE-NOREF-02',
    version: 'v1.8',
    effectiveDate: '2026-01-15',
    sourceCitation: 'Marketplace Seller SLA §4.2 · Mandatory Rail Reference Policy',
    holdingParty: 'seller',
    contradictionSummary:
      'Seller marked refund processed internally with zero UTR/RRN rail proof.',
    deadlineHours: 24,
  },
  stuck_settlement: {
    ruleId: 'RULE-STUCK-03',
    version: 'v2.0',
    effectiveDate: '2026-03-01',
    sourceCitation: 'Payment Aggregator Settlement SLA · T+2 Release Clause',
    holdingParty: 'gateway',
    contradictionSummary:
      'Gateway settlement instruction exceeded its clearing window without release.',
    deadlineHours: 24,
  },
  duplicate_debit: {
    ruleId: 'RULE-DUP-01',
    version: 'v1.5',
    effectiveDate: '2025-11-01',
    sourceCitation: 'NPCI UPI Duplicate Debit Auto-Reversal Directive',
    holdingParty: 'acquiring_bank',
    contradictionSummary:
      'Two captures logged against one order; second debit remains unrefunded in suspense.',
    deadlineHours: 48,
  },
};

function resolveNow(now: Date | string): Date {
  if (now instanceof Date) {
    if (Number.isNaN(now.getTime())) {
      throw new Error('Invalid `now` Date provided to dueback-engine');
    }
    return new Date(now.getTime());
  }
  if (typeof now === 'string' && now.trim()) {
    const parsed = new Date(now);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  throw new Error('Explicit `now` timestamp is required in dueback-engine');
}

export function formatIstStamp(d: Date): string {
  const istMs = d.getTime() + 330 * 60 * 1000;
  const ist = new Date(istMs);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = String(ist.getUTCDate()).padStart(2, '0');
  const month = months[ist.getUTCMonth()];
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  const mm = String(ist.getUTCMinutes()).padStart(2, '0');
  return `${day} ${month}, ${hh}:${mm} IST`;
}

function deterministicId(prefix: string, seed: string, seq: number): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  const suffix = String((hash + seq) % 10000).padStart(4, '0');
  return `${prefix}-${suffix}-${seq}`;
}

function addHoursIso(base: Date, hours: number): string {
  return new Date(base.getTime() + hours * 60 * 60 * 1000).toISOString();
}

function makeEvent(
  caseId: string,
  seq: number,
  nowDate: Date,
  actor: EventLogEntry['actor'],
  action: string,
  detail: string,
  ruleId?: string,
  metadata?: Record<string, unknown>
): CaseEvent {
  return {
    id: `LOG-${caseId}-${nowDate.getTime()}-${seq}`,
    caseId,
    seq,
    timestamp: formatIstStamp(nowDate),
    actor,
    action,
    detail,
    ...(ruleId ? { ruleId } : {}),
    ...(metadata ? { metadata } : {}),
  };
}

export function toCase(c: Case | RefundCase, now: Date | string): Case {
  if ('marketplaceId' in c && 'version' in c) {
    return c;
  }
  const iso = resolveNow(now).toISOString();
  const hours = c.ruleMatch.deadlineHours;
  const created = new Date(c.createdAt);
  const baseDate = Number.isNaN(created.getTime()) ? resolveNow(now) : created;
  return {
    ...c,
    marketplaceId: 'MKT-DEFAULT',
    customerId: `CUST-${c.orderId}`,
    sellerId: 'SELL-DEFAULT',
    sellerName: c.parties.find((p) => p.party === 'seller')?.name ?? 'Seller',
    productId: `PROD-${c.orderId}`,
    paymentMethod: 'upi',
    reasonCode: 'not_received',
    phase: 'refund',
    deadlineAt:
      c.status === 'resolved' || c.status === 'closed_unresolved' || hours === null
        ? null
        : addHoursIso(baseDate, hours),
    version: 1,
    updatedAt: iso,
    ruleMatch: {
      ...c.ruleMatch,
      breakType: c.ruleMatch.breakType,
      holdingParty: c.ruleMatch.holdingParty,
    },
    eventLog: c.eventLog.map((ev, idx) => ({
      ...ev,
      caseId: c.id,
      seq: idx + 1,
    })),
  };
}

export function toRefundCase(c: Case): RefundCase {
  const safeBreak: BreakType =
    c.ruleMatch.breakType === 'none' ? 'paid_not_credited' : c.ruleMatch.breakType;
  const safeHolding: PartyId = c.ruleMatch.holdingParty ?? 'marketplace';
  return {
    id: c.id,
    orderId: c.orderId,
    customerName: c.customerName,
    customerEmail: c.customerEmail,
    itemName: c.itemName,
    amountInr: c.amountInr,
    createdAt: c.createdAt,
    daysElapsed: c.daysElapsed,
    status: c.status,
    overdue: c.overdue,
    threeStates: c.threeStates,
    parties: c.parties,
    evidence: c.evidence,
    ruleMatch: {
      ...c.ruleMatch,
      breakType: safeBreak,
      holdingParty: safeHolding,
    },
    escalation: c.escalation,
    plainLanguageSummary: c.plainLanguageSummary,
    eventLog: c.eventLog.map(({ id, timestamp, actor, action, detail, ruleId }) => ({
      id,
      timestamp,
      actor,
      action,
      detail,
      ...(ruleId ? { ruleId } : {}),
    })),
  };
}

function classifyCreateRule(input: CreateCaseInput):
  | { kind: 'healthy'; deadlineHours: number }
  | { kind: 'break'; breakType: BreakType }
  | { kind: 'unclear'; reason: string } {
  const paymentDays = PAYMENT_METHOD_DEADLINE_DAYS[input.paymentMethod];
  const paymentHours = paymentDays * 24;

  if (input.signals?.ruleContextKnown === false) {
    return {
      kind: 'unclear',
      reason: 'Rule context is incomplete or ambiguous; routed to human compliance review without inventing a deadline.',
    };
  }

  if (input.breakType !== undefined) {
    if (input.breakType === 'none') {
      return { kind: 'healthy', deadlineHours: paymentHours };
    }
    if (input.breakType in RULE_TABLE) {
      return { kind: 'break', breakType: input.breakType as BreakType };
    }
    return {
      kind: 'unclear',
      reason: `Unrecognized break classification "${String(input.breakType)}"; routed to human compliance review.`,
    };
  }

  const s = input.signals;
  if (!s) {
    return { kind: 'healthy', deadlineHours: paymentHours };
  }

  if ((s.captureCount ?? 1) > 1) {
    return { kind: 'break', breakType: 'duplicate_debit' };
  }
  if ((s.gatewayQueuedHours ?? 0) > 48) {
    return { kind: 'break', breakType: 'stuck_settlement' };
  }
  if (s.sellerMarkedPaid && !s.railRef) {
    return { kind: 'break', breakType: 'no_reference' };
  }
  if (
    s.sellerMarkedPaid &&
    s.railRef &&
    (!isValidBankUtr(s.railRef) || s.issuingBankCredited === false)
  ) {
    return { kind: 'break', breakType: 'paid_not_credited' };
  }
  if (s.issuingBankCredited === false && !s.sellerMarkedPaid) {
    return { kind: 'healthy', deadlineHours: paymentHours };
  }

  return {
    kind: 'unclear',
    reason: 'No deterministic rule matched the provided signals; routed to human review.',
  };
}

/**
 * Pure case creation. Requires counterparties explicitly and never embeds hardcoded merchant names.
 */
export function createCase(input: CreateCaseInput, now: Date | string): EngineOutcome {
  const nowDate = resolveNow(now);
  const iso = nowDate.toISOString();
  const stamp = formatIstStamp(nowDate);
  const cleanOrder = input.orderId.trim().toUpperCase() || `ORD-${nowDate.getTime()}`;
  const caseId = input.id?.trim() || deterministicId('RF-2026', `${input.marketplaceId}:${cleanOrder}`, 1);
  const amountInr = input.amountInr > 0 ? Math.round(input.amountInr) : 1;
  const phase: CasePhase = input.phase ?? 'refund';
  const cp = input.counterparties;
  const sellerName = input.sellerName?.trim() || cp.seller.name;

  const classification = classifyCreateRule(input);
  const extracted = input.evidenceText?.trim()
    ? extractEvidenceFromText(input.evidenceText)
    : undefined;

  const evidence: EvidenceItem[] = input.evidenceText?.trim()
    ? [
        {
          id: `EV-${nowDate.getTime()}-1`,
          sourceParty: 'customer',
          type: 'bank_sms',
          title: 'Customer Intake Evidence',
          rawSnippet: input.evidenceText.trim(),
          extractedRef: extracted?.extractedRef,
          extractedAmountInr: extracted?.extractedAmountInr ?? amountInr,
          timestamp: stamp,
          confidence: extracted?.confidence ?? 0.6,
          verifiedByRules: true,
        },
      ]
    : [];

  if (classification.kind === 'healthy') {
    const deadlineAt = addHoursIso(nowDate, classification.deadlineHours);
    const days = PAYMENT_METHOD_DEADLINE_DAYS[input.paymentMethod];
    const parties: PartyRecord[] = [
      {
        party: 'marketplace',
        name: cp.marketplace.name,
        isSimulated: Boolean(cp.marketplace.isSimulated),
        claim: `Order ${cleanOrder} ${phase} opened.`,
        referenceCode: cleanOrder,
        timestamp: stamp,
        proofStrength: 'verified',
      },
      {
        party: 'seller',
        name: sellerName,
        isSimulated: Boolean(cp.seller.isSimulated),
        claim: 'Queued within initial processing window.',
        timestamp: stamp,
        proofStrength: 'partial',
      },
      {
        party: 'gateway',
        name: cp.gateway.name,
        isSimulated: cp.gateway.isSimulated ?? true,
        claim: 'Awaiting settlement batch within demo window.',
        timestamp: stamp,
        proofStrength: 'missing',
      },
      {
        party: 'acquiring_bank',
        name: cp.acquiringBank.name,
        isSimulated: cp.acquiringBank.isSimulated ?? true,
        claim: 'No settlement entry yet.',
        timestamp: stamp,
        proofStrength: 'missing',
      },
      {
        party: 'issuing_bank',
        name: cp.issuingBank.name,
        isSimulated: cp.issuingBank.isSimulated ?? true,
        claim: 'No inward credit posted yet.',
        timestamp: stamp,
        proofStrength: 'missing',
      },
    ];

    const ruleMatch: CaseRuleMatch = {
      ruleId: 'RULE-OPEN-00',
      version: 'v1.0',
      effectiveDate: '2026-04-01',
      sourceCitation: 'Dueback Payment-Method Demo Window Schedule',
      breakType: 'none',
      holdingParty: null,
      contradictionSummary: `No break detected; ${input.paymentMethod.toUpperCase()} ${phase} is within its ${days}-day demo window.`,
      deadlineHours: classification.deadlineHours,
    };

    const events: CaseEvent[] = [
      makeEvent(
        caseId,
        1,
        nowDate,
        'customer',
        'Case Opened',
        `Submitted ${cleanOrder} (${formatInr(amountInr)}) via ${input.paymentMethod}; ${days}-day demo window active.`
      ),
    ];

    const nextCase: Case = {
      id: caseId,
      orderId: cleanOrder,
      marketplaceId: input.marketplaceId,
      customerId: input.customerId,
      customerName: input.customerName.trim() || 'Shopper',
      customerEmail: input.customerEmail?.trim() || 'shopper@customer.example',
      sellerId: input.sellerId,
      sellerName,
      productId: input.productId,
      itemName: input.itemName.trim() || 'Order Item',
      amountInr,
      paymentMethod: input.paymentMethod,
      reasonCode: input.reasonCode,
      phase,
      createdAt: iso,
      updatedAt: iso,
      deadlineAt,
      daysElapsed: 0,
      status: 'opened',
      overdue: false,
      version: 1,
      threeStates: {
        initiated: {
          done: true,
          timestamp: stamp,
          note: `Case opened on ${cp.marketplace.name} for ${cleanOrder}.`,
        },
        processed: {
          done: false,
          note: `Within ${days}-day ${input.paymentMethod} processing window.`,
        },
        credited: {
          done: false,
          note: `Awaiting credit at ${cp.issuingBank.name}.`,
        },
      },
      parties,
      evidence,
      ruleMatch,
      escalation: {
        recipientParty: 'seller',
        recipientDesk: `${sellerName} Finance Operations`,
        subject: `Advisory [${classification.deadlineHours}h Demo Window]: ${cleanOrder} (${formatInr(amountInr)})`,
        body: `Case ${caseId} | Order ${cleanOrder} | ${formatInr(amountInr)}\nNo break detected. Demo window: ${days} day(s) for ${input.paymentMethod}.`,
        requiredAttachments: ['Order cancellation or return record'],
        deadlineLabel: `${classification.deadlineHours}h demo window active`,
      },
      plainLanguageSummary: `Your ${formatInr(amountInr)} refund is opened and within the ${days}-day ${input.paymentMethod.toUpperCase()} processing window. No break detected yet.`,
      eventLog: events,
    };

    return {
      case: nextCase,
      events,
      ok: true,
      message: `Case ${caseId} opened (no break detected).`,
    };
  }

  if (classification.kind === 'unclear') {
    const parties: PartyRecord[] = [
      {
        party: 'marketplace',
        name: cp.marketplace.name,
        isSimulated: Boolean(cp.marketplace.isSimulated),
        claim: `Order ${cleanOrder} submitted for review.`,
        referenceCode: cleanOrder,
        timestamp: stamp,
        proofStrength: 'verified',
      },
      {
        party: 'seller',
        name: sellerName,
        isSimulated: Boolean(cp.seller.isSimulated),
        claim: 'Ledger status inconclusive.',
        timestamp: stamp,
        proofStrength: 'partial',
      },
      {
        party: 'gateway',
        name: cp.gateway.name,
        isSimulated: cp.gateway.isSimulated ?? true,
        claim: 'Requires manual rail inspection.',
        timestamp: stamp,
        proofStrength: 'partial',
      },
      {
        party: 'acquiring_bank',
        name: cp.acquiringBank.name,
        isSimulated: cp.acquiringBank.isSimulated ?? true,
        claim: 'Unverified.',
        timestamp: stamp,
        proofStrength: 'missing',
      },
      {
        party: 'issuing_bank',
        name: cp.issuingBank.name,
        isSimulated: cp.issuingBank.isSimulated ?? true,
        claim: 'No confirmed credit.',
        timestamp: stamp,
        proofStrength: 'missing',
      },
    ];

    const ruleMatch: CaseRuleMatch = {
      ruleId: 'RULE-UNCLEAR-00',
      version: 'v1.0',
      effectiveDate: '2026-04-01',
      sourceCitation: 'Dueback Deterministic Boundary Policy · Manual Fallback',
      breakType: 'none',
      holdingParty: null,
      contradictionSummary: classification.reason,
      deadlineHours: null,
      unclearReason: classification.reason,
    };

    const events: CaseEvent[] = [
      makeEvent(
        caseId,
        1,
        nowDate,
        'customer',
        'Case Opened',
        `Submitted ${cleanOrder} (${formatInr(amountInr)}).`
      ),
      makeEvent(
        caseId,
        2,
        nowDate,
        'rules_engine',
        'No Rule Matched · Routed to Human Review',
        classification.reason,
        'RULE-UNCLEAR-00',
        { humanReviewRequired: true }
      ),
    ];

    const nextCase: Case = {
      id: caseId,
      orderId: cleanOrder,
      marketplaceId: input.marketplaceId,
      customerId: input.customerId,
      customerName: input.customerName.trim() || 'Shopper',
      customerEmail: input.customerEmail?.trim() || 'shopper@customer.example',
      sellerId: input.sellerId,
      sellerName,
      productId: input.productId,
      itemName: input.itemName.trim() || 'Order Item',
      amountInr,
      paymentMethod: input.paymentMethod,
      reasonCode: input.reasonCode,
      phase,
      createdAt: iso,
      updatedAt: iso,
      deadlineAt: null,
      daysElapsed: 0,
      status: 'opened',
      overdue: false,
      version: 1,
      threeStates: {
        initiated: { done: true, timestamp: stamp, note: `Case opened on ${cp.marketplace.name}.` },
        processed: { done: false, note: 'Pending human compliance review.' },
        credited: { done: false, note: `No inward credit at ${cp.issuingBank.name}.` },
      },
      parties,
      evidence,
      ruleMatch,
      escalation: {
        recipientParty: 'marketplace',
        recipientDesk: 'Human Compliance & Exceptions Desk',
        subject: `Human Review Required: ${cleanOrder} (${formatInr(amountInr)})`,
        body: `Case ${caseId} | Order ${cleanOrder} | ${formatInr(amountInr)}\n${classification.reason}\nNo deterministic deadline was invented.`,
        requiredAttachments: ['Order record', 'Party ledger exports'],
        deadlineLabel: 'Manual human review (no rule matched)',
      },
      plainLanguageSummary:
        'Our rules engine could not match a clear rule from the current records and has routed this case to a human reviewer instead of guessing a deadline.',
      eventLog: events,
    };

    return {
      case: nextCase,
      events,
      ok: true,
      message: `Case ${caseId} routed to human review (${classification.reason}).`,
    };
  }

  // Deterministic break matched
  const rule = RULE_TABLE[classification.breakType];
  const deadlineAt = addHoursIso(nowDate, rule.deadlineHours);
  const parties: PartyRecord[] = [
    {
      party: 'marketplace',
      name: cp.marketplace.name,
      isSimulated: Boolean(cp.marketplace.isSimulated),
      claim: `Order ${cleanOrder} ${phase} confirmed.`,
      referenceCode: cleanOrder,
      timestamp: stamp,
      proofStrength: 'verified',
    },
    {
      party: 'seller',
      name: sellerName,
      isSimulated: Boolean(cp.seller.isSimulated),
      claim:
        classification.breakType === 'no_reference'
          ? 'Marked processed without rail UTR.'
          : 'Refund instruction submitted.',
      timestamp: stamp,
      proofStrength: classification.breakType === 'no_reference' ? 'contradiction' : 'partial',
    },
    {
      party: 'gateway',
      name: cp.gateway.name,
      isSimulated: cp.gateway.isSimulated ?? true,
      claim:
        classification.breakType === 'stuck_settlement'
          ? 'Queued in settlement batch past release window.'
          : classification.breakType === 'duplicate_debit'
            ? 'Two captures logged against single order.'
            : 'Rail trace logged.',
      timestamp: stamp,
      proofStrength:
        classification.breakType === 'stuck_settlement' ||
        classification.breakType === 'duplicate_debit'
          ? 'contradiction'
          : 'partial',
    },
    {
      party: 'acquiring_bank',
      name: cp.acquiringBank.name,
      isSimulated: cp.acquiringBank.isSimulated ?? true,
      claim:
        rule.holdingParty === 'acquiring_bank'
          ? 'Pending outbound settlement reconciliation.'
          : 'No entry.',
      timestamp: stamp,
      proofStrength: rule.holdingParty === 'acquiring_bank' ? 'contradiction' : 'missing',
    },
    {
      party: 'issuing_bank',
      name: cp.issuingBank.name,
      isSimulated: cp.issuingBank.isSimulated ?? true,
      claim: 'No inward credit posted.',
      timestamp: stamp,
      proofStrength: 'missing',
    },
  ];

  const holdingPartyEntityName =
    parties.find((p) => p.party === rule.holdingParty)?.name ?? PARTY_META[rule.holdingParty].label;

  const events: CaseEvent[] = [
    makeEvent(
      caseId,
      1,
      nowDate,
      'customer',
      'Case Opened',
      `Submitted ${cleanOrder} (${formatInr(amountInr)}) with ${input.paymentMethod} record.`
    ),
    makeEvent(
      caseId,
      2,
      nowDate,
      'rules_engine',
      `Break Detected · ${BREAK_META[classification.breakType].shortTitle}`,
      `Fired ${rule.ruleId} (${rule.version}): ${rule.contradictionSummary}`,
      rule.ruleId
    ),
  ];

  const nextCase: Case = {
    id: caseId,
    orderId: cleanOrder,
    marketplaceId: input.marketplaceId,
    customerId: input.customerId,
    customerName: input.customerName.trim() || 'Shopper',
    customerEmail: input.customerEmail?.trim() || 'shopper@customer.example',
    sellerId: input.sellerId,
    sellerName,
    productId: input.productId,
    itemName: input.itemName.trim() || 'Order Item',
    amountInr,
    paymentMethod: input.paymentMethod,
    reasonCode: input.reasonCode,
    phase,
    createdAt: iso,
    updatedAt: iso,
    deadlineAt,
    daysElapsed: 0,
    status: 'break_detected',
    overdue: false,
    version: 1,
    threeStates: {
      initiated: {
        done: true,
        timestamp: stamp,
        note: `Refund initiated for ${cleanOrder} on ${cp.marketplace.name}.`,
      },
      processed: {
        done: classification.breakType !== 'no_reference',
        timestamp: classification.breakType !== 'no_reference' ? stamp : undefined,
        note:
          classification.breakType === 'no_reference'
            ? 'Seller marked processed internally without rail reference.'
            : 'Hand-off logged; awaiting confirmed bank settlement.',
      },
      credited: {
        done: false,
        note: `No confirmed credit on ${cp.issuingBank.name} ledger.`,
      },
    },
    parties,
    evidence,
    ruleMatch: {
      ruleId: rule.ruleId,
      version: rule.version,
      effectiveDate: rule.effectiveDate,
      sourceCitation: rule.sourceCitation,
      breakType: classification.breakType,
      holdingParty: rule.holdingParty,
      contradictionSummary: rule.contradictionSummary,
      deadlineHours: rule.deadlineHours,
    },
    escalation: {
      recipientParty: rule.holdingParty,
      recipientDesk: `${holdingPartyEntityName} Reconciliation Desk`,
      subject: `Action Required [${rule.deadlineHours}h Demo SLA]: ${cleanOrder} (${formatInr(amountInr)})`,
      body: `Case ${caseId} | Order ${cleanOrder} | ${formatInr(amountInr)}\nRule ${rule.ruleId} (${rule.version}): ${rule.contradictionSummary}\n\nProvide verified 12+ digit NPCI UTR or release settlement within ${rule.deadlineHours} hours (demo SLA).`,
      requiredAttachments: ['Order cancellation record', 'Customer bank evidence'],
      deadlineLabel: `${rule.deadlineHours}h demo SLA upon dispatch`,
    },
    plainLanguageSummary: `${rule.contradictionSummary} Dueback has assembled the dossier for ${holdingPartyEntityName} with a ${rule.deadlineHours}-hour demo escalation deadline.`,
    eventLog: events,
  };

  return {
    case: nextCase,
    events,
    ok: true,
    message: `Case ${caseId} opened with ${BREAK_META[classification.breakType].shortTitle}.`,
  };
}

/**
 * Pure evidence ingestion.
 * - Rejects evidence on resolved / closed_unresolved cases.
 * - Bank SMS resolves ONLY if UTR valid AND amount present AND amount === case.amountInr AND credit direction.
 * - Return photo with sameProductLikelihood < 0.4 or modelMatch === false flags EVIDENCE_MISMATCH for human review.
 * - Never approves or rejects a case based on a photo.
 */
export function applyEvidence(
  rawCase: Case | RefundCase,
  input: ApplyEvidenceInput,
  now: Date | string
): EngineOutcome {
  const nowDate = resolveNow(now);
  const c = toCase(rawCase, nowDate);
  const iso = nowDate.toISOString();
  const stamp = formatIstStamp(nowDate);
  const seq = c.eventLog.length + 1;

  if (c.status === 'resolved' || c.status === 'closed_unresolved') {
    return {
      case: c,
      events: [],
      ok: false,
      code: 'ALREADY_RESOLVED',
      message: `Case ${c.id} is already ${c.status === 'resolved' ? 'resolved' : 'closed'}; new evidence rejected.`,
    };
  }

  const evidenceType = input.type ?? 'bank_sms';

  if (evidenceType === 'return_photo') {
    const sameProductLikelihood = input.photo?.sameProductLikelihood ?? input.sameProductLikelihood;
    const modelMatch = input.photo?.modelMatch ?? input.modelMatch;
    const brandMatch = input.photo?.brandMatch;
    const colorMatch = input.photo?.colorMatch;

    const isMismatch =
      (typeof sameProductLikelihood === 'number' && sameProductLikelihood < 0.4) ||
      modelMatch === false ||
      input.signal === 'photo_mismatch';

    const newEv: EvidenceItem = {
      id: `EV-${c.id}-${nowDate.getTime()}-${seq}`,
      sourceParty: 'customer',
      type: 'return_photo',
      title: input.sourceLabel ?? 'Customer Return Photo',
      rawSnippet:
        input.text?.trim() ||
        `Photo ${input.fileName ?? 'return-photo'} (likelihood=${sameProductLikelihood ?? 'n/a'}, modelMatch=${String(modelMatch ?? 'n/a')})`,
      timestamp: stamp,
      confidence:
        typeof input.confidence === 'number'
          ? input.confidence
          : typeof sameProductLikelihood === 'number'
            ? sameProductLikelihood
            : isMismatch
              ? 0.35
              : 0.9,
      verifiedByRules: false,
    };

    if (isMismatch) {
      const mismatchReason =
        'EVIDENCE_MISMATCH: Return photo failed product verification; routed to human review.';
      const ev = makeEvent(
        c.id,
        seq,
        nowDate,
        'rules_engine',
        'EVIDENCE_MISMATCH · Routed to Human Review',
        `${mismatchReason} (sameProductLikelihood=${String(sameProductLikelihood ?? 'n/a')}, modelMatch=${String(modelMatch ?? 'n/a')})`,
        c.ruleMatch.ruleId,
        {
          flag: 'EVIDENCE_MISMATCH',
          humanReviewRequired: true,
          sameProductLikelihood,
          modelMatch,
          brandMatch,
          colorMatch,
        }
      );

      const nextCase: Case = {
        ...c,
        version: c.version + 1,
        updatedAt: iso,
        evidence: [...c.evidence, newEv],
        ruleMatch: {
          ...c.ruleMatch,
          unclearReason: mismatchReason,
          deadlineHours: null,
        },
        deadlineAt: null,
        escalation: {
          ...c.escalation,
          recipientDesk: 'Human Review Desk (Return Inspection)',
          deadlineLabel: 'Human review required (EVIDENCE_MISMATCH)',
        },
        plainLanguageSummary:
          'Your return photo did not match the expected item attributes (EVIDENCE_MISMATCH) and has been routed to a human reviewer. No automated approval or rejection was made.',
        eventLog: [...c.eventLog, ev],
      };

      return {
        case: nextCase,
        events: [ev],
        ok: true,
        autoResolved: false,
        code: 'EVIDENCE_MISMATCH',
        message: mismatchReason,
      };
    }

    const ev = makeEvent(
      c.id,
      seq,
      nowDate,
      'customer',
      'Return Photo Attached (Advisory Only)',
      'Return photo recorded for review; photo evidence never automatically approves or rejects a refund.',
      c.ruleMatch.ruleId,
      {
        sameProductLikelihood,
        modelMatch,
        brandMatch,
        colorMatch,
      }
    );

    const nextCase: Case = {
      ...c,
      version: c.version + 1,
      updatedAt: iso,
      evidence: [...c.evidence, newEv],
      eventLog: [...c.eventLog, ev],
    };

    return {
      case: nextCase,
      events: [ev],
      ok: true,
      autoResolved: false,
      message: 'Return photo recorded (advisory only; engine never approves or rejects from a photo).',
    };
  }

  // Bank SMS / statement evidence
  const rawText = input.text?.trim() ?? '';
  if (!rawText && !input.extractedRef) {
    return {
      case: c,
      events: [],
      ok: false,
      message: 'Paste a bank SMS, statement line, or UTR reference first.',
    };
  }

  const parsed = rawText ? extractEvidenceFromText(rawText) : undefined;
  const extractedRef = (input.extractedRef ?? parsed?.extractedRef)?.trim().toUpperCase();
  const extractedAmountInr = input.extractedAmountInr ?? parsed?.extractedAmountInr;
  const signal =
    input.signal ??
    (input.direction ? mapBankDirection(input.direction) : undefined) ??
    parsed?.signal ??
    'unknown';
  const confidence = input.confidence ?? parsed?.confidence ?? 0.5;
  const summary =
    parsed?.summary ??
    [
      extractedAmountInr !== undefined ? `Extracted amount ${formatInr(extractedAmountInr)}` : null,
      extractedRef ? `reference ${extractedRef}` : null,
      signal === 'credit_confirmed' ? 'credit phrasing present' : 'no credit settlement wording detected',
    ]
      .filter(Boolean)
      .join(' · ');

  const hasValidUtr = isValidBankUtr(extractedRef);
  const hasAmount = typeof extractedAmountInr === 'number' && Number.isFinite(extractedAmountInr);
  const amountMatches = hasAmount && extractedAmountInr === c.amountInr;
  const isCredit = signal === 'credit_confirmed';

  const validCredit = hasValidUtr && hasAmount && amountMatches && isCredit;

  const newEv: EvidenceItem = {
    id: `EV-${c.id}-${nowDate.getTime()}-${seq}`,
    sourceParty: 'customer',
    type: evidenceType,
    title: input.sourceLabel ?? 'Customer Uploaded Evidence',
    rawSnippet: rawText || `Ref ${extractedRef ?? 'none'}`,
    extractedRef,
    extractedAmountInr,
    timestamp: stamp,
    confidence,
    verifiedByRules: validCredit || signal === 'debit_present',
  };

  if (validCredit && extractedRef) {
    const ev = makeEvent(
      c.id,
      seq,
      nowDate,
      'customer',
      'Credit Proof Uploaded & Verified',
      `Deterministic extractor matched UTR ${extractedRef} and ${formatInr(extractedAmountInr!)} (${summary}). Case closed.`,
      c.ruleMatch.ruleId
    );

    const nextCase: Case = {
      ...c,
      status: 'resolved',
      overdue: false,
      deadlineAt: null,
      version: c.version + 1,
      updatedAt: iso,
      evidence: [...c.evidence, newEv],
      threeStates: {
        ...c.threeStates,
        credited: {
          done: true,
          timestamp: stamp,
          note: `Customer statement verified credit of ${formatInr(c.amountInr)} via UTR ${extractedRef}.`,
        },
      },
      parties: c.parties.map((p) =>
        p.party === 'issuing_bank'
          ? {
              ...p,
              claim: `Credit verified via uploaded bank proof (${extractedRef}).`,
              referenceCode: extractedRef,
              timestamp: stamp,
              proofStrength: 'verified',
            }
          : p
      ),
      escalation: {
        ...c.escalation,
        deadlineLabel: 'Closed on confirmed credit',
      },
      plainLanguageSummary: `Credit confirmed via UTR ${extractedRef}. This case is now resolved.`,
      eventLog: [...c.eventLog, ev],
    };

    return {
      case: nextCase,
      events: [ev],
      ok: true,
      autoResolved: true,
      message: `Matched valid credit UTR ${extractedRef} — case automatically resolved.`,
    };
  }

  // Keep open; emit clear diagnostic when credit UTR is present without an amount
  const detail =
    isCredit && hasValidUtr && !hasAmount
      ? `${input.sourceLabel ?? 'Customer Uploaded Evidence'}: amount missing, needs confirmation (ref ${extractedRef}).`
      : isCredit && hasValidUtr && hasAmount && !amountMatches
        ? `${input.sourceLabel ?? 'Customer Uploaded Evidence'}: amount mismatch (expected ${formatInr(c.amountInr)}, got ${formatInr(extractedAmountInr!)}) — case remains open.`
        : `${input.sourceLabel ?? 'Customer Uploaded Evidence'}: ${summary} (confidence ${Math.round(confidence * 100)}%).`;

  const ev = makeEvent(
    c.id,
    seq,
    nowDate,
    'customer',
    'Customer Evidence Attached',
    detail
  );

  const nextCase: Case = {
    ...c,
    version: c.version + 1,
    updatedAt: iso,
    evidence: [...c.evidence, newEv],
    eventLog: [...c.eventLog, ev],
  };

  const userMessage =
    isCredit && hasValidUtr && !hasAmount
      ? 'Amount missing, needs confirmation — case remains open.'
      : isCredit && hasValidUtr && hasAmount && !amountMatches
        ? `Extracted amount ${formatInr(extractedAmountInr!)} does not match case amount ${formatInr(c.amountInr)} — case remains open.`
        : `Attached evidence (${summary}). Credit not yet confirmed, so case remains open.`;

  return {
    case: nextCase,
    events: [ev],
    ok: true,
    autoResolved: false,
    message: userMessage,
  };
}

/**
 * Pure escalation dispatch. Uses ruleMatch.deadlineHours (never hardcoded '48h' or 'statutory').
 */
export function escalate(
  rawCase: Case | RefundCase,
  input: EscalateInput,
  now: Date | string
): EngineOutcome {
  const nowDate = resolveNow(now);
  const c = toCase(rawCase, nowDate);
  const iso = nowDate.toISOString();
  const stamp = formatIstStamp(nowDate);
  const seq = c.eventLog.length + 1;

  if (c.status === 'resolved' || c.status === 'closed_unresolved') {
    return {
      case: c,
      events: [],
      ok: false,
      code: 'ALREADY_RESOLVED',
      message: `Case ${c.id} is already ${c.status === 'resolved' ? 'resolved' : 'closed'}.`,
    };
  }

  const hours = c.ruleMatch.deadlineHours;
  const recipientDesk = input.recipientDesk ?? c.escalation.recipientDesk;
  const deadlineLabel = hours
    ? `${hours}h demo countdown active`
    : 'Manual review (unclear rule — no demo deadline)';
  const deadlineAt = hours ? addHoursIso(nowDate, hours) : null;

  const ev = makeEvent(
    c.id,
    seq,
    nowDate,
    'support_agent',
    'Escalation Dispatched',
    input.note?.trim()
      ? `${input.note.trim()} (Sent dossier to ${recipientDesk} citing ${c.ruleMatch.ruleId}.)`
      : `Sent deadline-bound dossier to ${recipientDesk} citing ${c.ruleMatch.ruleId}.`,
    c.ruleMatch.ruleId
  );

  const nextCase: Case = {
    ...c,
    status: 'escalated',
    deadlineAt,
    version: c.version + 1,
    updatedAt: iso,
    escalation: {
      ...c.escalation,
      recipientDesk,
      sentAt: stamp,
      deadlineLabel,
    },
    plainLanguageSummary: `Escalated to ${recipientDesk} with verified order, gateway, and bank records. ${
      hours
        ? `Demo response window: ${hours} hours.`
        : 'Flagged for human compliance review.'
    }`,
    eventLog: [...c.eventLog, ev],
  };

  return {
    case: nextCase,
    events: [ev],
    ok: true,
    message: `Escalation sent to ${recipientDesk}.`,
  };
}

/**
 * Pure credit confirmation. Closes case ONLY with valid 12-22 char alphanumeric UTR/RRN.
 */
export function confirmCredit(
  rawCase: Case | RefundCase,
  input: ConfirmCreditInput,
  now: Date | string
): EngineOutcome {
  const nowDate = resolveNow(now);
  const c = toCase(rawCase, nowDate);
  const iso = nowDate.toISOString();
  const stamp = formatIstStamp(nowDate);
  const seq = c.eventLog.length + 1;

  if (c.status === 'resolved' || c.status === 'closed_unresolved') {
    return {
      case: c,
      events: [],
      ok: false,
      code: 'ALREADY_RESOLVED',
      message: `Case ${c.id} is already ${c.status === 'resolved' ? 'resolved' : 'closed'}.`,
    };
  }

  const cleanRef = input.utr.trim().toUpperCase();
  if (!isValidBankUtr(cleanRef)) {
    return {
      case: c,
      events: [],
      ok: false,
      code: 'INVALID_UTR',
      message:
        'Deterministic matcher requires a valid 12–22 character alphanumeric UTR/RRN before closing a case.',
    };
  }

  const ev = makeEvent(
    c.id,
    seq,
    nowDate,
    input.actor ?? 'bank_mock',
    'Credit Confirmed · Case Resolved',
    `Verified UTR ${cleanRef} matched ${formatInr(c.amountInr)} credit at issuing bank.`,
    c.ruleMatch.ruleId
  );

  const nextCase: Case = {
    ...c,
    status: 'resolved',
    overdue: false,
    deadlineAt: null,
    version: c.version + 1,
    updatedAt: iso,
    threeStates: {
      ...c.threeStates,
      credited: {
        done: true,
        timestamp: stamp,
        note: `Confirmed ${formatInr(c.amountInr)} credit at issuing bank under UTR ${cleanRef}.`,
      },
    },
    parties: c.parties.map((p) =>
      p.party === 'issuing_bank'
        ? {
            ...p,
            claim: `Credited ${formatInr(c.amountInr)} via verified UTR ${cleanRef}.`,
            referenceCode: cleanRef,
            timestamp: stamp,
            proofStrength: 'verified',
          }
        : p
    ),
    escalation: {
      ...c.escalation,
      deadlineLabel: 'Closed on confirmed credit',
    },
    plainLanguageSummary: `Your ${formatInr(c.amountInr)} refund has been confirmed credited to your issuing bank under UTR ${cleanRef}. Case closed with verified audit trail.`,
    eventLog: [...c.eventLog, ev],
  };

  return {
    case: nextCase,
    events: [ev],
    ok: true,
    message: `Case closed on confirmed credit (${cleanRef}).`,
  };
}

/**
 * Pure overdue handler (idempotent: calling twice appends zero additional events).
 * An overdue healthy case becomes stuck_settlement, escalated, with a holdingParty and plain-language explanation.
 */
export function markOverdue(
  rawCase: Case | RefundCase,
  input: MarkOverdueInput,
  now: Date | string
): EngineOutcome {
  const nowDate = resolveNow(now);
  const c = toCase(rawCase, nowDate);
  const iso = nowDate.toISOString();
  const stamp = formatIstStamp(nowDate);
  const seq = c.eventLog.length + 1;

  if (c.status === 'resolved' || c.status === 'closed_unresolved') {
    return {
      case: c,
      events: [],
      ok: false,
      code: 'ALREADY_RESOLVED',
      message: `Case ${c.id} is already closed; cannot mark overdue.`,
    };
  }

  if (c.overdue) {
    return {
      case: c,
      events: [],
      ok: true,
      message: `Case ${c.id} is already marked overdue.`,
    };
  }

  // Healthy case crossing demo deadline becomes stuck_settlement and is escalated to gateway
  if (c.ruleMatch.breakType === 'none') {
    const stuckRule = RULE_TABLE.stuck_settlement;
    const gatewayName = c.parties.find((p) => p.party === 'gateway')?.name ?? 'Payment Gateway';
    const explanation =
      input.reason?.trim() ||
      `The demo processing window elapsed without bank credit. Dueback flagged this as a stuck settlement held by ${gatewayName} and escalated it for immediate release.`;

    const ev = makeEvent(
      c.id,
      seq,
      nowDate,
      'rules_engine',
      'Demo Deadline Elapsed · Escalated as Stuck Settlement',
      explanation,
      stuckRule.ruleId
    );

    const nextCase: Case = {
      ...c,
      status: 'escalated',
      overdue: true,
      version: c.version + 1,
      updatedAt: iso,
      parties: c.parties.map((p) =>
        p.party === 'gateway'
          ? {
              ...p,
              claim: 'Demo window elapsed; settlement release pending.',
              proofStrength: 'contradiction',
            }
          : p
      ),
      ruleMatch: {
        ruleId: stuckRule.ruleId,
        version: stuckRule.version,
        effectiveDate: stuckRule.effectiveDate,
        sourceCitation: stuckRule.sourceCitation,
        breakType: 'stuck_settlement',
        holdingParty: 'gateway',
        contradictionSummary: `Demo window elapsed without settlement; funds traced to ${gatewayName}.`,
        deadlineHours: stuckRule.deadlineHours,
      },
      escalation: {
        ...c.escalation,
        recipientParty: 'gateway',
        recipientDesk: `${gatewayName} Settlement Operations`,
        subject: `OVERDUE [${stuckRule.deadlineHours}h Demo SLA]: Stuck Settlement for ${c.orderId} (${formatInr(c.amountInr)})`,
        body: `To: ${gatewayName} Settlement Operations\n\nCase ${c.id} (${c.orderId}, ${formatInr(c.amountInr)}) crossed its demo processing window.\nRelease the settlement batch and emit a valid 12+ digit NPCI UTR within ${stuckRule.deadlineHours} hours.`,
        deadlineLabel: 'Demo deadline elapsed — escalated to gateway',
        sentAt: stamp,
      },
      plainLanguageSummary: explanation,
      eventLog: [...c.eventLog, ev],
    };

    return {
      case: nextCase,
      events: [ev],
      ok: true,
      message: `Healthy case ${c.id} expired into stuck_settlement and escalated to ${gatewayName}.`,
    };
  }

  const detail =
    input.reason?.trim() ||
    'Party demo deadline expired without confirmed credit; case returned to agent queue.';
  const ev = makeEvent(
    c.id,
    seq,
    nowDate,
    'rules_engine',
    'Demo Deadline Elapsed · Escalated Back',
    detail,
    c.ruleMatch.ruleId
  );

  const nextCase: Case = {
    ...c,
    status: 'escalated',
    overdue: true,
    version: c.version + 1,
    updatedAt: iso,
    escalation: {
      ...c.escalation,
      deadlineLabel: 'Demo deadline elapsed — returned to agent queue',
      sentAt: c.escalation.sentAt ?? stamp,
    },
    eventLog: [...c.eventLog, ev],
  };

  return {
    case: nextCase,
    events: [ev],
    ok: true,
    message: `Case ${c.id} marked overdue.`,
  };
}

/**
 * Pure demo overdue toggle. Uses ruleMatch.deadlineHours when clearing overdue (never hardcoded '48h').
 */
export function toggleOverdue(
  rawCase: Case | RefundCase,
  now: Date | string
): EngineOutcome {
  const nowDate = resolveNow(now);
  const c = toCase(rawCase, nowDate);
  if (!c.overdue) {
    return markOverdue(c, {}, nowDate);
  }

  if (c.status === 'resolved' || c.status === 'closed_unresolved') {
    return {
      case: c,
      events: [],
      ok: false,
      code: 'ALREADY_RESOLVED',
      message: `Case ${c.id} is already closed.`,
    };
  }

  const seq = c.eventLog.length + 1;
  const hours = c.ruleMatch.deadlineHours;
  const deadlineLabel = hours
    ? `${hours}h demo countdown active`
    : 'Manual review (no demo deadline set)';

  const ev = makeEvent(
    c.id,
    seq,
    nowDate,
    'rules_engine',
    'Demo SLA Timer Reset',
    `Demo overdue flag cleared (${deadlineLabel}).`,
    c.ruleMatch.ruleId
  );

  const nextCase: Case = {
    ...c,
    overdue: false,
    deadlineAt: hours ? addHoursIso(nowDate, hours) : null,
    version: c.version + 1,
    updatedAt: nowDate.toISOString(),
    escalation: {
      ...c.escalation,
      deadlineLabel,
    },
    eventLog: [...c.eventLog, ev],
  };

  return {
    case: nextCase,
    events: [ev],
    ok: true,
    message: `Demo overdue flag cleared (${deadlineLabel}).`,
  };
}

/**
 * Pure terminal closure without confirmed bank credit.
 */
export function closeUnresolved(
  rawCase: Case | RefundCase,
  input: CloseUnresolvedInput,
  now: Date | string
): EngineOutcome {
  const nowDate = resolveNow(now);
  const c = toCase(rawCase, nowDate);
  const reason = input.reason.trim();

  if (c.status === 'resolved') {
    return {
      case: c,
      events: [],
      ok: false,
      code: 'ALREADY_RESOLVED',
      message: `Case ${c.id} is already resolved with confirmed credit.`,
    };
  }

  if (c.status === 'closed_unresolved') {
    return {
      case: c,
      events: [],
      ok: true,
      message: `Case ${c.id} is already closed unresolved.`,
    };
  }

  if (!reason) {
    return {
      case: c,
      events: [],
      ok: false,
      code: 'REASON_REQUIRED',
      message: 'A closure reason is required to close a case as unresolved.',
    };
  }

  const seq = c.eventLog.length + 1;
  const ev = makeEvent(
    c.id,
    seq,
    nowDate,
    input.actor ?? 'support_agent',
    'Case Closed Unresolved',
    reason,
    c.ruleMatch.ruleId
  );

  const nextCase: Case = {
    ...c,
    status: 'closed_unresolved',
    overdue: false,
    deadlineAt: null,
    version: c.version + 1,
    updatedAt: nowDate.toISOString(),
    escalation: {
      ...c.escalation,
      deadlineLabel: 'Closed unresolved',
    },
    plainLanguageSummary: `This case was closed unresolved: ${reason}`,
    eventLog: [...c.eventLog, ev],
  };

  return {
    case: nextCase,
    events: [ev],
    ok: true,
    message: `Case ${c.id} closed as unresolved.`,
  };
}

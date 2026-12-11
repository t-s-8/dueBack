/*
 * RefundOS Deterministic Case & Rules Engine
 *
 * Principle (§8 of Project Brief):
 * "Deterministic. Rules and reference matching decide whether money is owed and who holds it.
 *  An LLM never decides a financial outcome. AI is used only for document extraction and
 *  plain-language summarising. Each rule carries a source and an effective date, and when a
 *  rule is unclear the engine says it does not know instead of inventing a deadline."
 */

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
  type: 'order_record' | 'seller_webhook' | 'gateway_settlement' | 'bank_sms' | 'bank_statement';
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
  actor: 'rules_engine' | 'customer' | 'support_agent' | 'gateway_mock' | 'bank_mock';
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
        deadlineLabel: '48 hours · Statutory TAT elapsed',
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

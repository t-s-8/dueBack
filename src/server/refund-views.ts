import type { Case, CaseEvent } from '@/lib/api-types';
import { formatIstStamp, isValidBankUtr, type EvidenceItem } from '@/lib/dueback-engine';
import {
  buildCustomerResolutionReport,
  type CustomerResolutionReport,
} from '@/lib/resolution-calendar';

export interface UnifiedRefundPayload {
  id: string;
  orderId: string;
  amount: number;
  status: string;
  bankReference?: string;
  creditUtr?: string;
  creditNote?: string;
  cancelledAt: string;
  initiatedAt: string;
  referenceAddedAt?: string;
  creditConfirmedAt?: string;
  updatedAt: string;
  report?: CustomerResolutionReport;
}

function isIsoTimestamp(value?: string): value is string {
  if (!value) return false;
  return /^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value));
}

function findSellerReference(c: Case): { bankReference?: string; referenceAddedAt?: string } {
  for (let i = c.eventLog.length - 1; i >= 0; i -= 1) {
    const ev = c.eventLog[i];
    const metaRef =
      typeof ev.metadata?.bankReference === 'string' ? ev.metadata.bankReference.trim() : '';
    if (metaRef) {
      const recordedAt =
        typeof ev.metadata?.recordedAt === 'string' && isIsoTimestamp(ev.metadata.recordedAt)
          ? ev.metadata.recordedAt
          : isIsoTimestamp(ev.timestamp)
            ? ev.timestamp
            : c.updatedAt;
      return { bankReference: metaRef, referenceAddedAt: recordedAt };
    }
    if (ev.actor === 'seller') {
      const match = ev.detail.match(/\b([A-Z0-9]{8,22})\b/);
      if (match?.[1]) {
        return {
          bankReference: match[1],
          referenceAddedAt: isIsoTimestamp(ev.timestamp) ? ev.timestamp : c.updatedAt,
        };
      }
    }
  }

  for (let i = c.evidence.length - 1; i >= 0; i -= 1) {
    const item = c.evidence[i];
    if (
      (item.sourceParty === 'seller' ||
        item.sourceParty === 'gateway' ||
        item.sourceParty === 'acquiring_bank') &&
      item.extractedRef?.trim()
    ) {
      return {
        bankReference: item.extractedRef.trim(),
        referenceAddedAt: isIsoTimestamp(item.timestamp) ? item.timestamp : c.updatedAt,
      };
    }
  }

  const partyRef = c.parties.find(
    (p) =>
      (p.party === 'seller' || p.party === 'gateway' || p.party === 'acquiring_bank') &&
      Boolean(p.referenceCode?.trim())
  );
  if (partyRef?.referenceCode) {
    return {
      bankReference: partyRef.referenceCode.trim(),
      referenceAddedAt: isIsoTimestamp(partyRef.timestamp) ? partyRef.timestamp : c.updatedAt,
    };
  }

  return {};
}

function findCreditProof(c: Case): {
  creditUtr?: string;
  creditNote?: string;
  creditConfirmedAt?: string;
} {
  // Credit proof is only reported once the deterministic engine has resolved the case.
  if (c.status !== 'resolved') {
    return {};
  }

  let resolvingEvent: CaseEvent | undefined;
  for (let i = c.eventLog.length - 1; i >= 0; i -= 1) {
    const ev = c.eventLog[i];
    if (
      ev.action.includes('Credit Confirmed') ||
      ev.action.includes('Credit Proof Uploaded') ||
      ev.action.includes('Credited')
    ) {
      resolvingEvent = ev;
      break;
    }
  }

  const issuingRef = c.parties
    .find((p) => p.party === 'issuing_bank')
    ?.referenceCode?.trim();

  let verifiedEvidenceRef: string | undefined;
  for (let i = c.evidence.length - 1; i >= 0; i -= 1) {
    const item = c.evidence[i];
    if (
      item.verifiedByRules &&
      (item.type === 'bank_sms' || item.type === 'bank_statement') &&
      item.extractedRef?.trim()
    ) {
      verifiedEvidenceRef = item.extractedRef.trim();
      break;
    }
  }

  const noteText = c.threeStates.credited.note ?? resolvingEvent?.detail;
  const noteUtrMatch = noteText?.match(/\b([A-Z0-9]{12,22})\b/);
  const creditUtr =
    (issuingRef && isValidBankUtr(issuingRef) ? issuingRef : undefined) ??
    verifiedEvidenceRef ??
    (noteUtrMatch?.[1] && isValidBankUtr(noteUtrMatch[1]) ? noteUtrMatch[1] : undefined) ??
    issuingRef;

  const creditConfirmedAt =
    resolvingEvent && isIsoTimestamp(resolvingEvent.timestamp)
      ? resolvingEvent.timestamp
      : c.updatedAt;

  return {
    creditUtr,
    creditNote: noteText,
    creditConfirmedAt,
  };
}

export function caseToEmbedPayload(c: Case, now: Date = new Date()): UnifiedRefundPayload {
  const { bankReference, referenceAddedAt } = findSellerReference(c);
  const { creditUtr, creditNote, creditConfirmedAt } = findCreditProof(c);

  const openEvent = c.eventLog.find(
    (ev) => ev.action.includes('Opened') || ev.action.includes('Initiated')
  );
  const initiatedAt =
    openEvent && isIsoTimestamp(openEvent.timestamp) ? openEvent.timestamp : c.createdAt;

  const mappedStatus =
    c.status === 'resolved'
      ? 'resolved'
      : bankReference || c.threeStates.processed.done
        ? 'awaiting_credit'
        : 'opened';

  return {
    id: c.id,
    orderId: c.orderId,
    amount: c.amountInr,
    status: mappedStatus,
    ...(bankReference ? { bankReference, referenceAddedAt } : {}),
    ...(creditUtr ? { creditUtr } : {}),
    ...(creditNote ? { creditNote } : {}),
    cancelledAt: c.createdAt,
    initiatedAt,
    ...(creditConfirmedAt ? { creditConfirmedAt } : {}),
    updatedAt: c.updatedAt,
    report: buildCustomerResolutionReport(c, now),
  };
}

export function applySellerBankReferenceToCase(
  cur: Case,
  rawBankReference: string,
  now: Date
): { nextCase: Case; events: CaseEvent[] } {
  const cleanRef = rawBankReference.trim();
  const iso = now.toISOString();
  const stamp = formatIstStamp(now);
  const seq = cur.eventLog.length + 1;

  const newEvidence: EvidenceItem = {
    id: `EV-${cur.id}-${now.getTime()}-${seq}`,
    sourceParty: 'seller',
    type: 'seller_webhook',
    title: 'Seller Bank Reference',
    rawSnippet: `Seller submitted bank reference ${cleanRef}`,
    extractedRef: cleanRef,
    timestamp: stamp,
    confidence: 1,
    verifiedByRules: true,
  };

  const event: CaseEvent = {
    id: `LOG-${cur.id}-${now.getTime()}-${seq}`,
    caseId: cur.id,
    seq,
    timestamp: iso,
    actor: 'seller',
    action: 'Seller Reference Added',
    detail: `Seller attached bank settlement reference ${cleanRef} for ${cur.orderId}.`,
    ruleId: cur.ruleMatch.ruleId,
    metadata: {
      orderId: cur.orderId,
      bankReference: cleanRef,
      recordedAt: iso,
    },
  };

  const nextCase: Case = {
    ...cur,
    version: cur.version + 1,
    updatedAt: iso,
    threeStates: {
      ...cur.threeStates,
      processed: {
        done: true,
        timestamp: stamp,
        note: `Seller submitted bank reference ${cleanRef}.`,
      },
    },
    parties: cur.parties.map((p) =>
      p.party === 'seller'
        ? {
            ...p,
            claim: `Seller submitted bank settlement reference (${cleanRef}).`,
            referenceCode: cleanRef,
            timestamp: stamp,
            proofStrength: 'verified',
          }
        : p
    ),
    evidence: [...cur.evidence, newEvidence],
    eventLog: [...cur.eventLog, event],
  };

  return { nextCase, events: [event] };
}

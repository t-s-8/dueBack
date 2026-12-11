'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  createInitialCases,
  extractEvidenceFromText,
  formatInr,
  isValidBankUtr,
  PARTY_META,
  type BreakType,
  type RefundCase,
} from './refundos-engine';

const STORAGE_KEY = 'refundos-cases-v1';

interface RefundOSContextValue {
  cases: RefundCase[];
  hydrated: boolean;
  sendEscalation: (caseId: string) => void;
  confirmCredit: (caseId: string, utrInput: string) => { ok: boolean; message: string };
  addCustomerEvidence: (
    caseId: string,
    rawText: string,
    sourceLabel?: string
  ) => { ok: boolean; message: string; autoResolved?: boolean };
  createCustomerCase: (input: {
    orderId: string;
    customerName: string;
    itemName: string;
    amountInr: number;
    breakType: BreakType;
    evidenceText: string;
  }) => RefundCase;
  toggleOverdueDemo: (caseId: string) => void;
  exportAuditTrail: (caseId?: string) => void;
  resetDemoData: () => void;
}

const RefundOSContext = createContext<RefundOSContextValue | null>(null);

function nowIstLabel(): string {
  const d = new Date();
  const day = String(d.getDate()).padStart(2, '0');
  const month = d.toLocaleString('en-US', { month: 'short' });
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${day} ${month}, ${hh}:${mm} IST`;
}

export function RefundOSProvider({ children }: { children: ReactNode }) {
  const [cases, setCases] = useState<RefundCase[]>(() => createInitialCases());
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as RefundCase[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setCases(parsed);
        }
      }
    } catch {
      /* storage unavailable */
    }
    setHydrated(true);
  }, []);

  const persist = useCallback((next: RefundCase[]) => {
    setCases(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable */
    }
  }, []);

  const sendEscalation = useCallback(
    (caseId: string) => {
      const stamp = nowIstLabel();
      persist(
        cases.map((c) => {
          if (c.id !== caseId) return c;
          const nextStatus = c.status === 'resolved' ? 'resolved' : 'escalated';
          return {
            ...c,
            status: nextStatus,
            escalation: {
              ...c.escalation,
              sentAt: stamp,
              deadlineLabel: c.ruleMatch.deadlineHours
                ? `${c.ruleMatch.deadlineHours}h statutory countdown active`
                : 'Manual compliance review (ambiguous rule)',
            },
            plainLanguageSummary: `Escalated to ${c.escalation.recipientDesk} with verified order, gateway, and bank records. ${
              c.ruleMatch.deadlineHours
                ? `Response required within ${c.ruleMatch.deadlineHours} hours.`
                : 'Flagged for human compliance review.'
            }`,
            eventLog: [
              ...c.eventLog,
              {
                id: `LOG-${Date.now()}`,
                timestamp: stamp,
                actor: 'support_agent',
                action: 'Escalation Dispatched',
                detail: `Sent deadline-bound dossier to ${c.escalation.recipientDesk} citing ${c.ruleMatch.ruleId}.`,
                ruleId: c.ruleMatch.ruleId,
              },
            ],
          };
        })
      );
    },
    [cases, persist]
  );

  const confirmCredit = useCallback(
    (caseId: string, utrInput: string) => {
      const cleanRef = utrInput.trim().toUpperCase();
      if (!isValidBankUtr(cleanRef)) {
        return {
          ok: false,
          message:
            'Deterministic matcher requires a valid 12–22 character alphanumeric UTR/RRN before closing a case.',
        };
      }
      const stamp = nowIstLabel();
      persist(
        cases.map((c) => {
          if (c.id !== caseId) return c;
          return {
            ...c,
            status: 'resolved',
            overdue: false,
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
            plainLanguageSummary: `Your ${formatInr(c.amountInr)} refund has been confirmed credited to your issuing bank under UTR ${cleanRef}. Case closed with verified audit trail.`,
            eventLog: [
              ...c.eventLog,
              {
                id: `LOG-${Date.now()}`,
                timestamp: stamp,
                actor: 'bank_mock',
                action: 'Credit Confirmed · Case Resolved',
                detail: `Verified UTR ${cleanRef} matched ${formatInr(c.amountInr)} credit at issuing bank.`,
                ruleId: c.ruleMatch.ruleId,
              },
            ],
          };
        })
      );
      return { ok: true, message: `Case closed on confirmed credit (${cleanRef}).` };
    },
    [cases, persist]
  );

  const addCustomerEvidence = useCallback(
    (caseId: string, rawText: string, sourceLabel = 'Customer Uploaded Evidence') => {
      if (!rawText.trim()) {
        return { ok: false, message: 'Paste a bank SMS, statement line, or UTR reference first.' };
      }
      const extracted = extractEvidenceFromText(rawText);
      const stamp = nowIstLabel();
      const targetCase = cases.find((c) => c.id === caseId);
      if (!targetCase) return { ok: false, message: 'Case not found.' };

      const validCredit =
        extracted.signal === 'credit_confirmed' &&
        isValidBankUtr(extracted.extractedRef) &&
        (!extracted.extractedAmountInr || extracted.extractedAmountInr === targetCase.amountInr);

      persist(
        cases.map((c) => {
          if (c.id !== caseId) return c;
          const newEv = {
            id: `EV-${Date.now()}`,
            sourceParty: 'customer' as const,
            type: 'bank_sms' as const,
            title: sourceLabel,
            rawSnippet: rawText.trim(),
            extractedRef: extracted.extractedRef,
            extractedAmountInr: extracted.extractedAmountInr,
            timestamp: stamp,
            confidence: extracted.confidence,
            verifiedByRules: validCredit || extracted.signal === 'debit_present',
          };

          if (validCredit && extracted.extractedRef) {
            return {
              ...c,
              status: 'resolved',
              overdue: false,
              evidence: [...c.evidence, newEv],
              threeStates: {
                ...c.threeStates,
                credited: {
                  done: true,
                  timestamp: stamp,
                  note: `Customer statement verified credit of ${formatInr(c.amountInr)} via UTR ${extracted.extractedRef}.`,
                },
              },
              parties: c.parties.map((p) =>
                p.party === 'issuing_bank'
                  ? {
                      ...p,
                      claim: `Credit verified via uploaded bank proof (${extracted.extractedRef}).`,
                      referenceCode: extracted.extractedRef,
                      timestamp: stamp,
                      proofStrength: 'verified',
                    }
                  : p
              ),
              plainLanguageSummary: `Credit confirmed via UTR ${extracted.extractedRef}. This case is now resolved.`,
              eventLog: [
                ...c.eventLog,
                {
                  id: `LOG-${Date.now()}`,
                  timestamp: stamp,
                  actor: 'customer',
                  action: 'Credit Proof Uploaded & Verified',
                  detail: `Deterministic extractor matched UTR ${extracted.extractedRef} (${extracted.summary}). Case closed.`,
                  ruleId: c.ruleMatch.ruleId,
                },
              ],
            };
          }

          return {
            ...c,
            evidence: [...c.evidence, newEv],
            eventLog: [
              ...c.eventLog,
              {
                id: `LOG-${Date.now()}`,
                timestamp: stamp,
                actor: 'customer',
                action: 'Customer Evidence Attached',
                detail: `${sourceLabel}: ${extracted.summary} (confidence ${Math.round(
                  extracted.confidence * 100
                )}%).`,
              },
            ],
          };
        })
      );

      if (validCredit) {
        return {
          ok: true,
          autoResolved: true,
          message: `Matched valid credit UTR ${extracted.extractedRef} — case automatically resolved.`,
        };
      }
      return {
        ok: true,
        autoResolved: false,
        message: `Attached evidence (${extracted.summary}). Credit not yet confirmed, so case remains open.`,
      };
    },
    [cases, persist]
  );

  const createCustomerCase = useCallback(
    (input: {
      orderId: string;
      customerName: string;
      itemName: string;
      amountInr: number;
      breakType: BreakType;
      evidenceText: string;
    }) => {
      const stamp = nowIstLabel();
      const id = `RF-2026-${Math.floor(5000 + Math.random() * 4900)}`;
      const extracted = extractEvidenceFromText(input.evidenceText || '');
      const cleanOrder = input.orderId.trim().toUpperCase() || `ORD-${Math.floor(90000 + Math.random() * 9000)}`;
      const ruleMap: Record<
        BreakType,
        {
          ruleId: string;
          version: string;
          effectiveDate: string;
          sourceCitation: string;
          holdingParty: RefundCase['ruleMatch']['holdingParty'];
          contradiction: string;
          deadlineHours: number;
        }
      > = {
        paid_not_credited: {
          ruleId: 'RULE-PNC-04',
          version: 'v2.1',
          effectiveDate: '2026-04-01',
          sourceCitation: 'RBI Harmonised TAT for Failed Transactions',
          holdingParty: 'acquiring_bank',
          contradiction: 'Seller marked refund paid, but valid 12+ digit UTR credit is absent at issuing bank.',
          deadlineHours: 48,
        },
        no_reference: {
          ruleId: 'RULE-NOREF-02',
          version: 'v1.8',
          effectiveDate: '2026-01-15',
          sourceCitation: 'Marketplace Seller SLA §4.2',
          holdingParty: 'seller',
          contradiction: 'Seller marked refund processed with zero UTR/RRN rail proof.',
          deadlineHours: 24,
        },
        stuck_settlement: {
          ruleId: 'RULE-STUCK-03',
          version: 'v2.0',
          effectiveDate: '2026-03-01',
          sourceCitation: 'Payment Aggregator Settlement SLA',
          holdingParty: 'gateway',
          contradiction: 'Gateway settlement instruction exceeded 48h T+2 clearing window.',
          deadlineHours: 24,
        },
        duplicate_debit: {
          ruleId: 'RULE-DUP-01',
          version: 'v1.5',
          effectiveDate: '2025-11-01',
          sourceCitation: 'NPCI UPI Duplicate Debit Auto-Reversal Directive',
          holdingParty: 'acquiring_bank',
          contradiction: 'Two captures logged against one order; second debit unrefunded.',
          deadlineHours: 48,
        },
      };

      const rule = ruleMap[input.breakType];
      const newCase: RefundCase = {
        id,
        orderId: cleanOrder,
        customerName: input.customerName.trim() || 'Shopper.example',
        customerEmail: 'shopper@customer.example',
        itemName: input.itemName.trim() || 'Cancelled Marketplace Order',
        amountInr: input.amountInr > 0 ? input.amountInr : 4999,
        createdAt: new Date().toISOString(),
        daysElapsed: 5,
        status: 'break_detected',
        overdue: false,
        threeStates: {
          initiated: { done: true, timestamp: stamp, note: `Refund initiated for ${cleanOrder}.` },
          processed: {
            done: input.breakType !== 'no_reference',
            timestamp: input.breakType !== 'no_reference' ? stamp : undefined,
            note:
              input.breakType === 'no_reference'
                ? 'Seller marked processed internally without rail reference.'
                : 'Hand-off logged; awaiting confirmed bank settlement.',
          },
          credited: { done: false, note: 'No confirmed credit on issuing bank ledger.' },
        },
        parties: [
          {
            party: 'marketplace',
            name: 'BazaarNorth.example',
            isSimulated: false,
            claim: `Order ${cleanOrder} cancelled.`,
            referenceCode: cleanOrder,
            timestamp: stamp,
            proofStrength: 'verified',
          },
          {
            party: 'seller',
            name: 'Partner Merchant.example',
            isSimulated: false,
            claim: input.breakType === 'no_reference' ? 'Marked processed (no UTR).' : 'Refund submitted.',
            timestamp: stamp,
            proofStrength: input.breakType === 'no_reference' ? 'contradiction' : 'partial',
          },
          {
            party: 'gateway',
            name: 'PayBridge Rail (Simulated)',
            isSimulated: true,
            claim:
              input.breakType === 'stuck_settlement'
                ? 'Queued in settlement batch past SLA.'
                : 'Rail trace logged.',
            timestamp: stamp,
            proofStrength: input.breakType === 'stuck_settlement' ? 'contradiction' : 'partial',
          },
          {
            party: 'acquiring_bank',
            name: 'Indus Merchant Bank (Simulated)',
            isSimulated: true,
            claim: rule.holdingParty === 'acquiring_bank' ? 'Pending outbound settlement reconciliation.' : 'No entry.',
            timestamp: stamp,
            proofStrength: rule.holdingParty === 'acquiring_bank' ? 'contradiction' : 'missing',
          },
          {
            party: 'issuing_bank',
            name: 'Deccan Citizen Bank (Simulated)',
            isSimulated: true,
            claim: 'No inward credit posted.',
            timestamp: stamp,
            proofStrength: 'missing',
          },
        ],
        evidence: [
          {
            id: `EV-${Date.now()}`,
            sourceParty: 'customer',
            type: 'bank_sms',
            title: 'Customer Intake Evidence',
            rawSnippet: input.evidenceText.trim() || `Order ${cleanOrder} · ${formatInr(input.amountInr)} uncredited.`,
            extractedRef: extracted.extractedRef,
            extractedAmountInr: extracted.extractedAmountInr ?? input.amountInr,
            timestamp: stamp,
            confidence: extracted.confidence,
            verifiedByRules: true,
          },
        ],
        ruleMatch: {
          ruleId: rule.ruleId,
          version: rule.version,
          effectiveDate: rule.effectiveDate,
          sourceCitation: rule.sourceCitation,
          breakType: input.breakType,
          holdingParty: rule.holdingParty,
          contradictionSummary: rule.contradiction,
          deadlineHours: rule.deadlineHours,
        },
        escalation: {
          recipientParty: rule.holdingParty,
          recipientDesk: `${PARTY_META[rule.holdingParty].label} Reconciliation Desk`,
          subject: `Action Required [${rule.deadlineHours}h SLA]: ${cleanOrder} (${formatInr(input.amountInr)})`,
          body: `Case ${id} | Order ${cleanOrder} | ${formatInr(input.amountInr)}\nRule ${rule.ruleId} (${rule.version}): ${rule.contradiction}\n\nProvide verified 12+ digit NPCI UTR or release settlement within ${rule.deadlineHours} hours.`,
          requiredAttachments: ['Order cancellation record', 'Customer bank evidence'],
          deadlineLabel: `${rule.deadlineHours} hours SLA upon dispatch`,
        },
        plainLanguageSummary: `${rule.contradiction} RefundOS has assembled the dossier for ${PARTY_META[rule.holdingParty].label} with a ${rule.deadlineHours}-hour escalation deadline.`,
        eventLog: [
          {
            id: `LOG-${Date.now()}`,
            timestamp: stamp,
            actor: 'customer',
            action: 'Case Opened',
            detail: `Submitted ${cleanOrder} (${formatInr(input.amountInr)}) with customer evidence.`,
          },
          {
            id: `LOG-${Date.now() + 1}`,
            timestamp: stamp,
            actor: 'rules_engine',
            action: 'Break Detected',
            detail: `Fired ${rule.ruleId} (${rule.version}): ${rule.contradiction}`,
            ruleId: rule.ruleId,
          },
        ],
      };

      persist([newCase, ...cases]);
      return newCase;
    },
    [cases, persist]
  );

  const toggleOverdueDemo = useCallback(
    (caseId: string) => {
      const stamp = nowIstLabel();
      persist(
        cases.map((c) => {
          if (c.id !== caseId) return c;
          const nextOverdue = !c.overdue;
          return {
            ...c,
            overdue: nextOverdue,
            escalation: {
              ...c.escalation,
              deadlineLabel: nextOverdue ? 'Deadline elapsed — returned to agent queue' : '48h statutory countdown active',
            },
            eventLog: [
              ...c.eventLog,
              {
                id: `LOG-${Date.now()}`,
                timestamp: stamp,
                actor: 'rules_engine',
                action: nextOverdue ? 'Deadline Elapsed · Escalated Back' : 'SLA Timer Reset',
                detail: nextOverdue
                  ? 'Party deadline expired without confirmed credit; case returned to agent queue.'
                  : 'Demo SLA flag cleared.',
              },
            ],
          };
        })
      );
    },
    [cases, persist]
  );

  const exportAuditTrail = useCallback(
    (caseId?: string) => {
      const payload = caseId ? cases.find((c) => c.id === caseId) : cases;
      if (!payload) return;
      const blob = new Blob(
        [
          JSON.stringify(
            {
              exportedAt: new Date().toISOString(),
              system: 'RefundOS Clearinghouse Audit Export (Demo)',
              note: 'Gateway & bank events are simulated and labelled.',
              data: payload,
            },
            null,
            2
          ),
        ],
        { type: 'application/json' }
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = caseId ? `refundos-audit-${caseId}.json` : 'refundos-operations-audit.json';
      a.click();
      URL.revokeObjectURL(url);
    },
    [cases]
  );

  const resetDemoData = useCallback(() => {
    const fresh = createInitialCases();
    persist(fresh);
  }, [persist]);

  return (
    <RefundOSContext.Provider
      value={{
        cases,
        hydrated,
        sendEscalation,
        confirmCredit,
        addCustomerEvidence,
        createCustomerCase,
        toggleOverdueDemo,
        exportAuditTrail,
        resetDemoData,
      }}
    >
      {children}
    </RefundOSContext.Provider>
  );
}

export function useRefundOS() {
  const ctx = useContext(RefundOSContext);
  if (!ctx) {
    throw new Error('useRefundOS must be used inside <RefundOSProvider>');
  }
  return ctx;
}

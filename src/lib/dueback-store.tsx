'use client';

import {
  createContext,
  useCallback,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  applyEvidence,
  closeUnresolved,
  confirmCredit as confirmCreditEngine,
  createCase,
  createInitialCases,
  escalate,
  toRefundCase,
  toggleOverdue,
  type BreakType,
  type RefundCase,
} from './dueback-engine';

const STORAGE_KEY = 'dueback-cases-v1';
const INITIAL_CASES = createInitialCases();

interface DuebackContextValue {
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
  closeCaseUnresolved: (caseId: string, reason: string) => { ok: boolean; message: string };
  exportAuditTrail: (caseId?: string) => void;
  resetDemoData: () => void;
}

const DuebackContext = createContext<DuebackContextValue | null>(null);

const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cachedCases: RefundCase[] = INITIAL_CASES;

function subscribeCases(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getCasesSnapshot(): RefundCase[] {
  if (typeof window === 'undefined') return INITIAL_CASES;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === cachedRaw) return cachedCases;
    cachedRaw = raw;
    if (raw) {
      const parsed = JSON.parse(raw) as RefundCase[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        cachedCases = parsed;
        return cachedCases;
      }
    }
  } catch {
    /* storage unavailable */
  }
  cachedCases = INITIAL_CASES;
  return cachedCases;
}

function getServerCasesSnapshot(): RefundCase[] {
  return INITIAL_CASES;
}

const subscribeNoop = () => () => {};

export function DuebackProvider({ children }: { children: ReactNode }) {
  const cases = useSyncExternalStore(subscribeCases, getCasesSnapshot, getServerCasesSnapshot);
  const hydrated = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false
  );

  const persist = useCallback((next: RefundCase[]) => {
    cachedCases = next;
    try {
      const raw = JSON.stringify(next);
      cachedRaw = raw;
      window.localStorage.setItem(STORAGE_KEY, raw);
    } catch {
      /* storage unavailable */
    }
    listeners.forEach((fn) => fn());
  }, []);

  const sendEscalation = useCallback(
    (caseId: string) => {
      const now = new Date();
      persist(
        cases.map((c) => {
          if (c.id !== caseId) return c;
          const res = escalate(c, {}, now);
          return res.ok ? toRefundCase(res.case) : c;
        })
      );
    },
    [cases, persist]
  );

  const confirmCredit = useCallback(
    (caseId: string, utrInput: string) => {
      const targetCase = cases.find((c) => c.id === caseId);
      if (!targetCase) return { ok: false, message: 'Case not found.' };

      const res = confirmCreditEngine(targetCase, { utr: utrInput }, new Date());
      if (!res.ok) {
        return { ok: false, message: res.message };
      }

      const nextCase = toRefundCase(res.case);
      persist(cases.map((c) => (c.id === caseId ? nextCase : c)));
      return { ok: true, message: res.message };
    },
    [cases, persist]
  );

  const addCustomerEvidence = useCallback(
    (caseId: string, rawText: string, sourceLabel = 'Customer Uploaded Evidence') => {
      const targetCase = cases.find((c) => c.id === caseId);
      if (!targetCase) return { ok: false, message: 'Case not found.' };

      const res = applyEvidence(
        targetCase,
        { type: 'bank_sms', text: rawText, sourceLabel },
        new Date()
      );
      if (!res.ok) {
        return { ok: false, message: res.message };
      }

      const nextCase = toRefundCase(res.case);
      persist(cases.map((c) => (c.id === caseId ? nextCase : c)));
      return {
        ok: true,
        autoResolved: res.autoResolved,
        message: res.message,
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
      const now = new Date();
      const res = createCase(
        {
          id: `RF-2026-${Math.floor(5000 + (now.getTime() % 4900))}`,
          orderId: input.orderId,
          marketplaceId: 'MKT-BAZAARNORTH',
          customerId: `CUST-${now.getTime()}`,
          customerName: input.customerName,
          sellerId: 'SELL-PARTNER',
          sellerName: 'Partner Merchant.example',
          productId: `PROD-${now.getTime()}`,
          itemName: input.itemName,
          amountInr: input.amountInr,
          paymentMethod: 'upi',
          reasonCode: 'not_received',
          phase: 'refund',
          breakType: input.breakType,
          evidenceText: input.evidenceText,
          counterparties: {
            marketplace: { name: 'BazaarNorth.example', isSimulated: false },
            seller: { name: 'Partner Merchant.example', isSimulated: false },
            gateway: { name: 'PayBridge Rail (Simulated)', isSimulated: true },
            acquiringBank: { name: 'Indus Merchant Bank (Simulated)', isSimulated: true },
            issuingBank: { name: 'Deccan Citizen Bank (Simulated)', isSimulated: true },
          },
        },
        now
      );

      const newCase = toRefundCase(res.case);
      persist([newCase, ...cases]);
      return newCase;
    },
    [cases, persist]
  );

  const toggleOverdueDemo = useCallback(
    (caseId: string) => {
      const now = new Date();
      persist(
        cases.map((c) => {
          if (c.id !== caseId) return c;
          const res = toggleOverdue(c, now);
          return res.ok ? toRefundCase(res.case) : c;
        })
      );
    },
    [cases, persist]
  );

  const closeCaseUnresolved = useCallback(
    (caseId: string, reason: string) => {
      const targetCase = cases.find((c) => c.id === caseId);
      if (!targetCase) return { ok: false, message: 'Case not found.' };

      const res = closeUnresolved(targetCase, { reason }, new Date());
      if (!res.ok) {
        return { ok: false, message: res.message };
      }

      const nextCase = toRefundCase(res.case);
      persist(cases.map((c) => (c.id === caseId ? nextCase : c)));
      return { ok: true, message: res.message };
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
              system: 'Dueback Clearinghouse Audit Export (Demo)',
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
      a.download = caseId ? `dueback-audit-${caseId}.json` : 'dueback-operations-audit.json';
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
    <DuebackContext.Provider
      value={{
        cases,
        hydrated,
        sendEscalation,
        confirmCredit,
        addCustomerEvidence,
        createCustomerCase,
        toggleOverdueDemo,
        closeCaseUnresolved,
        exportAuditTrail,
        resetDemoData,
      }}
    >
      {children}
    </DuebackContext.Provider>
  );
}

export function useDueback() {
  const ctx = useContext(DuebackContext);
  if (!ctx) {
    throw new Error('useDueback must be used inside <DuebackProvider>');
  }
  return ctx;
}

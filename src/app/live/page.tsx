'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import type { Case, RiskRow, RiskTier } from '@/lib/api-types';
import { formatInr, PARTY_META, STATUS_LABELS } from '@/lib/dueback-engine';
import { NavBar } from '@/components/nav-bar';
import { SiteFooter } from '@/components/site-footer';
import {
  IconDeadline,
  IconDossier,
  IconReset,
  IconStamp,
  IconVerifiedSeal,
} from '@/components/icons';

type ActiveTab = 'cases' | 'trust';
type RiskView = 'customers' | 'sellers';

const TIER_META: Record<
  RiskTier,
  { label: string; color: string; bg: string; border: string; bar: string }
> = {
  TRUSTED: {
    label: 'TRUSTED',
    color: 'var(--sage)',
    bg: 'var(--sage-soft)',
    border: 'rgba(42, 107, 79, 0.28)',
    bar: 'var(--sage)',
  },
  WATCH: {
    label: 'WATCH',
    color: 'var(--amber)',
    bg: 'var(--amber-soft)',
    border: 'rgba(166, 106, 31, 0.28)',
    bar: 'var(--amber)',
  },
  REVIEW_REQUIRED: {
    label: 'REVIEW REQUIRED',
    color: 'var(--accent-ink)',
    bg: 'var(--accent-soft)',
    border: 'var(--accent-border)',
    bar: 'var(--accent)',
  },
  INSUFFICIENT_HISTORY: {
    label: 'INSUFFICIENT HISTORY',
    color: 'var(--slate)',
    bg: 'var(--slate-soft)',
    border: 'rgba(82, 96, 109, 0.28)',
    bar: 'var(--slate)',
  },
};

function formatDeadline(iso: string | null): string {
  if (!iso) return '—';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '—';
  return new Date(ts).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function formatServerTime(iso: string | null): string {
  if (!iso) return '—';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  return new Date(ts).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

function readApiError(data: unknown, fallback: string): string {
  if (!data || typeof data !== 'object') return fallback;
  const record = data as { error?: { message?: unknown }; message?: unknown };
  if (typeof record.error?.message === 'string' && record.error.message.trim()) {
    return record.error.message;
  }
  if (typeof record.message === 'string' && record.message.trim()) {
    return record.message;
  }
  return fallback;
}

export default function LiveConsolePage() {
  // Password lives strictly in React state (memory only, never localStorage/sessionStorage).
  const [passwordInput, setPasswordInput] = useState('');
  const [consolePassword, setConsolePassword] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authenticating, setAuthenticating] = useState(false);

  const [tab, setTab] = useState<ActiveTab>('cases');
  const [riskView, setRiskView] = useState<RiskView>('customers');

  const [cases, setCases] = useState<Case[]>([]);
  const [serverTime, setServerTime] = useState<string | null>(null);
  const [casesLoading, setCasesLoading] = useState(false);
  const [casesError, setCasesError] = useState<string | null>(null);

  const [customerRows, setCustomerRows] = useState<RiskRow[]>([]);
  const [sellerRows, setSellerRows] = useState<RiskRow[]>([]);
  const [riskLoading, setRiskLoading] = useState(false);
  const [riskError, setRiskError] = useState<string | null>(null);
  const [expandedRiskIds, setExpandedRiskIds] = useState<Record<string, boolean>>({});

  const [clockBusy, setClockBusy] = useState<'24' | '48' | 'reset' | null>(null);
  const [escalatingId, setEscalatingId] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [isTabVisible, setIsTabVisible] = useState(true);

  const handleUnauthorized = useCallback(() => {
    setConsolePassword(null);
    setAuthError('Wrong password');
    setCases([]);
    setCustomerRows([]);
    setSellerRows([]);
  }, []);

  const fetchCases = useCallback(
    async (pwd: string, showSpinner = false) => {
      if (showSpinner) setCasesLoading(true);
      try {
        const res = await fetch('/api/v1/console/cases', {
          cache: 'no-store',
          headers: { 'x-console-password': pwd },
        });
        if (res.status === 401) {
          handleUnauthorized();
          return false;
        }
        const data = (await res.json()) as {
          cases?: Case[];
          serverTime?: string;
          error?: { message?: string };
        };
        if (!res.ok) {
          setCasesError(readApiError(data, `Failed to load cases (${res.status}).`));
          return false;
        }
        setCases(Array.isArray(data.cases) ? data.cases : []);
        setServerTime(data.serverTime ?? null);
        setCasesError(null);
        return true;
      } catch {
        setCasesError('Network error while contacting /api/v1/console/cases.');
        return false;
      } finally {
        if (showSpinner) setCasesLoading(false);
      }
    },
    [handleUnauthorized]
  );

  const fetchRisk = useCallback(
    async (pwd: string, showSpinner = false) => {
      if (showSpinner) setRiskLoading(true);
      try {
        const headers = { 'x-console-password': pwd };
        const [custRes, sellRes] = await Promise.all([
          fetch('/api/v1/console/risk/customers', { cache: 'no-store', headers }),
          fetch('/api/v1/console/risk/sellers', { cache: 'no-store', headers }),
        ]);

        if (custRes.status === 401 || sellRes.status === 401) {
          handleUnauthorized();
          return false;
        }

        const custData = (await custRes.json()) as { rows?: RiskRow[] };
        const sellData = (await sellRes.json()) as { rows?: RiskRow[] };

        if (!custRes.ok || !sellRes.ok) {
          const msg = !custRes.ok
            ? readApiError(custData, `Customer risk request failed (${custRes.status}).`)
            : readApiError(sellData, `Seller risk request failed (${sellRes.status}).`);
          setRiskError(msg);
          return false;
        }

        setCustomerRows(Array.isArray(custData.rows) ? custData.rows : []);
        setSellerRows(Array.isArray(sellData.rows) ? sellData.rows : []);
        setRiskError(null);
        return true;
      } catch {
        setRiskError('Network error while loading Trust & Risk scores.');
        return false;
      } finally {
        if (showSpinner) setRiskLoading(false);
      }
    },
    [handleUnauthorized]
  );

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    const candidate = passwordInput.trim();
    if (!candidate) {
      setAuthError('Enter the console password.');
      return;
    }

    setAuthenticating(true);
    setAuthError(null);
    setCasesLoading(true);
    setRiskLoading(true);

    try {
      const ok = await fetchCases(candidate, false);
      if (ok) {
        setConsolePassword(candidate);
        setPasswordInput('');
        await fetchRisk(candidate, false);
      }
    } finally {
      setAuthenticating(false);
      setCasesLoading(false);
      setRiskLoading(false);
    }
  }

  function handleLock() {
    setConsolePassword(null);
    setAuthError(null);
    setActionNotice(null);
    setCases([]);
    setCustomerRows([]);
    setSellerRows([]);
  }

  // Track tab visibility and poll /api/v1/console/cases every 3s only while visible.
  useEffect(() => {
    if (!consolePassword) return;

    const handleVisibility = () => {
      const visible = document.visibilityState === 'visible';
      setIsTabVisible(visible);
      if (visible && tab === 'cases') {
        void fetchCases(consolePassword, false);
      }
    };

    handleVisibility();
    document.addEventListener('visibilitychange', handleVisibility);

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && tab === 'cases') {
        void fetchCases(consolePassword, false);
      }
    }, 3000);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(timer);
    };
  }, [consolePassword, tab, fetchCases]);

  async function handleAdvanceClock(hours: 24 | 48) {
    if (!consolePassword || clockBusy) return;
    setClockBusy(hours === 24 ? '24' : '48');
    setActionNotice(null);
    try {
      const res = await fetch('/api/v1/console/demo/advance-clock', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-console-password': consolePassword,
        },
        body: JSON.stringify({ hours }),
      });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = (await res.json()) as {
        clockOffsetHours?: number;
        overdueCaseIds?: string[];
      };
      if (!res.ok) {
        setActionNotice({ ok: false, text: readApiError(data, 'Could not advance clock.') });
        return;
      }
      const overdueCount = Array.isArray(data.overdueCaseIds) ? data.overdueCaseIds.length : 0;
      setActionNotice({
        ok: true,
        text: `Demo clock advanced +${hours}h (offset ${data.clockOffsetHours ?? hours}h · ${overdueCount} overdue).`,
      });
      await Promise.all([fetchCases(consolePassword, false), fetchRisk(consolePassword, false)]);
    } catch {
      setActionNotice({ ok: false, text: 'Network error while advancing clock.' });
    } finally {
      setClockBusy(null);
    }
  }

  async function handleResetDemo() {
    if (!consolePassword || clockBusy) return;
    setClockBusy('reset');
    setActionNotice(null);
    try {
      const res = await fetch('/api/v1/console/demo/reset', {
        method: 'POST',
        headers: { 'x-console-password': consolePassword },
      });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = (await res.json()) as {
        seededCases?: number;
        seededOrders?: number;
      };
      if (!res.ok) {
        setActionNotice({ ok: false, text: readApiError(data, 'Could not reset demo data.') });
        return;
      }
      setActionNotice({
        ok: true,
        text: `Demo reset: re-seeded ${data.seededCases ?? 0} cases across ${data.seededOrders ?? 0} orders; clock offset reset to 0h.`,
      });
      await Promise.all([fetchCases(consolePassword, true), fetchRisk(consolePassword, true)]);
    } catch {
      setActionNotice({ ok: false, text: 'Network error while resetting demo.' });
    } finally {
      setClockBusy(null);
    }
  }

  async function handleEscalate(row: Case) {
    if (!consolePassword || escalatingId) return;
    setEscalatingId(row.id);
    setActionNotice(null);
    try {
      const res = await fetch(`/api/v1/console/cases/${encodeURIComponent(row.id)}/escalate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-console-password': consolePassword,
        },
        body: JSON.stringify({ expectedVersion: row.version }),
      });
      if (res.status === 401) {
        handleUnauthorized();
        return;
      }
      const data = (await res.json()) as { case?: Case };
      if (!res.ok) {
        setActionNotice({
          ok: false,
          text: readApiError(data, `Could not escalate ${row.id}.`),
        });
        await fetchCases(consolePassword, false);
        return;
      }
      setActionNotice({
        ok: true,
        text: `Escalated ${row.id} to ${row.ruleMatch.holdingParty ?? 'assigned counterparty'}.`,
      });
      await fetchCases(consolePassword, false);
    } catch {
      setActionNotice({ ok: false, text: `Network error escalating ${row.id}.` });
    } finally {
      setEscalatingId(null);
    }
  }

  const customersUnderReview = useMemo(
    () => customerRows.filter((r) => r.tier === 'REVIEW_REQUIRED').length,
    [customerRows]
  );
  const sellersUnderReview = useMemo(
    () => sellerRows.filter((r) => r.tier === 'REVIEW_REQUIRED').length,
    [sellerRows]
  );

  const visibleRiskRows = riskView === 'customers' ? customerRows : sellerRows;

  return (
    <div className="min-h-screen flex flex-col">
      <NavBar />

      <main className="flex-1 pt-28 pb-24 px-6 sm:px-10">
        <div className="max-w-6xl mx-auto space-y-6">
          <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[var(--line)]">
            <div className="space-y-2">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--ink-3)]">
                Live Clearinghouse Queue · API-Backed
              </p>
              <h1 className="font-serif text-4xl sm:text-5xl leading-[1.02] tracking-[-0.025em] text-[var(--ink)]">
                Live <span className="italic text-[var(--accent)]">Operations</span>
              </h1>
              <p className="text-sm text-[var(--ink-2)] max-w-[60ch]">
                Real-time view of repository cases, demo SLA clock advancement, escalation actions,
                and advisory customer/seller trust tiers.
              </p>
            </div>

            {consolePassword && (
              <div className="flex flex-wrap items-center gap-2.5 self-start md:self-auto">
                <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl glass-inset font-mono text-[11px] text-[var(--ink-2)]">
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ background: isTabVisible ? 'var(--sage)' : 'var(--amber)' }}
                    aria-hidden="true"
                  />
                  <span>
                    {tab === 'cases'
                      ? isTabVisible
                        ? 'Polling 3s'
                        : 'Paused (tab hidden)'
                      : 'Advisory view'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={handleLock}
                  className="px-3.5 py-2 rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface)] text-xs font-mono text-[var(--ink)] hover:border-[var(--ink)] transition-colors cursor-pointer"
                >
                  Lock console
                </button>
              </div>
            )}
          </header>

          {!consolePassword ? (
            <section className="max-w-md mx-auto pt-6">
              <form
                onSubmit={handleUnlock}
                className="rounded-[24px] glass-strong p-6 sm:p-8 space-y-5"
              >
                <div className="space-y-1.5">
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--ink-3)]">
                    Operator Authentication
                  </p>
                  <h2 className="font-serif text-2xl text-[var(--ink)]">
                    Enter console password
                  </h2>
                  <p className="text-xs text-[var(--ink-2)]">
                    Kept in page memory only and sent via the{' '}
                    <code className="font-mono">x-console-password</code> header.
                  </p>
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="live-console-password"
                    className="block font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--ink-2)]"
                  >
                    Password
                  </label>
                  <input
                    id="live-console-password"
                    type="password"
                    autoComplete="off"
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="DEMO_CONSOLE_PASSWORD"
                    className="w-full h-11 px-3.5 rounded-xl glass-inset font-mono text-sm text-[var(--ink)] placeholder:text-[var(--ink-3)]"
                  />
                </div>

                {authError && (
                  <p
                    role="alert"
                    className="rounded-xl px-3.5 py-2.5 text-xs font-mono border bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-ink)]"
                  >
                    {authError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={authenticating}
                  className="w-full h-11 rounded-[10px] bg-[var(--ink)] text-[var(--page)] text-sm font-medium hover:bg-[var(--accent)] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {authenticating ? 'Verifying…' : 'Unlock live console'}
                </button>
              </form>
            </section>
          ) : (
            <div className="space-y-5">
              {/* Tab Bar & Controls */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-[20px] glass p-3 sm:p-4">
                <div className="inline-flex items-center gap-1 rounded-xl p-1 glass-inset self-start">
                  <button
                    type="button"
                    onClick={() => setTab('cases')}
                    className={`px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      tab === 'cases'
                        ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                        : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                    }`}
                  >
                    Cases ({cases.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('trust');
                      if (consolePassword) void fetchRisk(consolePassword, false);
                    }}
                    className={`px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      tab === 'trust'
                        ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                        : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                    }`}
                  >
                    Trust &amp; Risk
                  </button>
                </div>

                {tab === 'cases' ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] text-[var(--ink-3)] mr-1">
                      Server clock: {formatServerTime(serverTime)}
                    </span>
                    <button
                      type="button"
                      disabled={clockBusy !== null}
                      onClick={() => void handleAdvanceClock(24)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface)] text-xs font-mono text-[var(--ink)] hover:border-[var(--ink)] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <IconDeadline size={13} />
                      <span>{clockBusy === '24' ? 'Advancing…' : 'Advance clock +24h'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={clockBusy !== null}
                      onClick={() => void handleAdvanceClock(48)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface)] text-xs font-mono text-[var(--ink)] hover:border-[var(--ink)] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <IconDeadline size={13} />
                      <span>{clockBusy === '48' ? 'Advancing…' : '+48h'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={clockBusy !== null}
                      onClick={() => void handleResetDemo()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[10px] bg-[var(--ink)] text-[var(--page)] text-xs font-mono hover:bg-[var(--accent)] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <IconReset size={13} />
                      <span>{clockBusy === 'reset' ? 'Resetting…' : 'Reset demo'}</span>
                    </button>
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-1 rounded-xl p-1 glass-inset self-start">
                    <button
                      type="button"
                      onClick={() => setRiskView('customers')}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        riskView === 'customers'
                          ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                          : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                      }`}
                    >
                      Customers ({customerRows.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setRiskView('sellers')}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                        riskView === 'sellers'
                          ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                          : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                      }`}
                    >
                      Sellers ({sellerRows.length})
                    </button>
                  </div>
                )}
              </div>

              {actionNotice && (
                <div
                  role="status"
                  className={`rounded-xl px-4 py-3 text-xs font-mono border ${
                    actionNotice.ok
                      ? 'bg-[var(--sage-soft)] border-[rgba(42,107,79,0.28)] text-[var(--sage)]'
                      : 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-ink)]'
                  }`}
                >
                  {actionNotice.text}
                </div>
              )}

              {tab === 'cases' ? (
                casesLoading ? (
                  <div className="rounded-[22px] glass p-6 space-y-3">
                    <div className="h-10 rounded-xl skeleton" />
                    <div className="h-12 rounded-xl skeleton" />
                    <div className="h-12 rounded-xl skeleton" />
                    <div className="h-12 rounded-xl skeleton" />
                  </div>
                ) : casesError ? (
                  <div className="rounded-[22px] glass p-8 text-center space-y-3">
                    <p className="font-mono text-xs text-[var(--accent-ink)]">{casesError}</p>
                    <button
                      type="button"
                      onClick={() => void fetchCases(consolePassword, true)}
                      className="px-4 py-2 rounded-[10px] bg-[var(--ink)] text-[var(--page)] text-xs font-mono cursor-pointer"
                    >
                      Retry
                    </button>
                  </div>
                ) : cases.length === 0 ? (
                  <div className="rounded-[22px] glass p-10 text-center space-y-2">
                    <IconDossier size={24} className="mx-auto text-[var(--ink-3)]" />
                    <h2 className="font-serif text-2xl text-[var(--ink)]">No cases recorded yet</h2>
                    <p className="text-sm text-[var(--ink-2)]">
                      Click <span className="font-mono">Reset demo</span> above to seed demo
                      cases or submit an order cancellation via ShopKart.
                    </p>
                  </div>
                ) : (
                  <div className="rounded-[22px] glass overflow-hidden">
                    <div className="overflow-x-auto archival-scroll">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-[var(--line)] bg-[var(--surface-2)] font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
                            <th className="py-3.5 px-4">ID</th>
                            <th className="py-3.5 px-4">Item</th>
                            <th className="py-3.5 px-4 text-right">Amount</th>
                            <th className="py-3.5 px-4">Status</th>
                            <th className="py-3.5 px-4">Holding Party</th>
                            <th className="py-3.5 px-4">Overdue</th>
                            <th className="py-3.5 px-4">Deadline</th>
                            <th className="py-3.5 px-4 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--line)] text-xs">
                          {cases.map((row) => {
                            const isClosed =
                              row.status === 'resolved' || row.status === 'closed_unresolved';
                            const isOverdue = row.overdue && !isClosed;
                            const holdingLabel = row.ruleMatch.holdingParty
                              ? (PARTY_META[row.ruleMatch.holdingParty]?.shortLabel ??
                                row.ruleMatch.holdingParty)
                              : '—';
                            const statusLabel = STATUS_LABELS[row.status] ?? row.status;

                            return (
                              <tr
                                key={row.id}
                                className="hover:bg-[rgba(250,247,240,0.55)] transition-colors"
                              >
                                <td className="py-3.5 px-4 align-middle">
                                  <p className="font-mono font-medium text-[var(--ink)]">
                                    {row.id}
                                  </p>
                                  <p className="font-mono text-[10px] text-[var(--ink-3)]">
                                    {row.orderId}
                                  </p>
                                </td>
                                <td className="py-3.5 px-4 align-middle text-[var(--ink)] max-w-[220px]">
                                  <p className="truncate font-medium">{row.itemName}</p>
                                  <p className="font-mono text-[10px] text-[var(--ink-3)]">
                                    {row.ruleMatch.breakType}
                                  </p>
                                </td>
                                <td className="py-3.5 px-4 align-middle text-right font-mono tabular-nums font-medium text-[var(--ink)]">
                                  {formatInr(row.amountInr)}
                                </td>
                                <td className="py-3.5 px-4 align-middle">
                                  <span
                                    className="inline-flex items-center px-2.5 py-1 rounded-md font-mono text-[11px] border"
                                    style={
                                      row.status === 'resolved'
                                        ? {
                                            background: 'var(--sage-soft)',
                                            color: 'var(--sage)',
                                            borderColor: 'rgba(42, 107, 79, 0.25)',
                                          }
                                        : row.status === 'escalated'
                                          ? {
                                              background: 'var(--amber-soft)',
                                              color: 'var(--amber)',
                                              borderColor: 'rgba(166, 106, 31, 0.28)',
                                            }
                                          : {
                                              background: 'var(--slate-soft)',
                                              color: 'var(--slate)',
                                              borderColor: 'rgba(82, 96, 109, 0.25)',
                                            }
                                    }
                                  >
                                    {statusLabel}
                                  </span>
                                </td>
                                <td className="py-3.5 px-4 align-middle font-mono text-[var(--ink-2)]">
                                  {holdingLabel}
                                </td>
                                <td className="py-3.5 px-4 align-middle">
                                  {isOverdue ? (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-mono text-[11px] border bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-ink)]">
                                      Overdue
                                    </span>
                                  ) : (
                                    <span className="font-mono text-[11px] text-[var(--ink-3)]">
                                      {isClosed ? 'Closed' : 'On track'}
                                    </span>
                                  )}
                                </td>
                                <td className="py-3.5 px-4 align-middle font-mono tabular-nums text-[var(--ink-2)]">
                                  {formatDeadline(row.deadlineAt)}
                                </td>
                                <td className="py-3.5 px-4 align-middle text-right">
                                  <button
                                    type="button"
                                    disabled={isClosed || escalatingId === row.id}
                                    onClick={() => void handleEscalate(row)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-[var(--ink)] text-[var(--page)] text-[11px] font-mono hover:bg-[var(--accent)] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                  >
                                    <IconStamp size={12} />
                                    <span>
                                      {escalatingId === row.id ? 'Escalating…' : 'Escalate'}
                                    </span>
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )
              ) : (
                <section className="space-y-5">
                  {/* KPI Strip */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="rounded-[18px] glass p-4 space-y-1">
                      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
                        Customers Under Review
                      </p>
                      <p className="font-mono text-3xl font-medium tabular-nums text-[var(--accent-ink)]">
                        {customersUnderReview}
                      </p>
                      <p className="text-[11px] text-[var(--ink-2)]">
                        Out of {customerRows.length} evaluated customers
                      </p>
                    </div>

                    <div className="rounded-[18px] glass p-4 space-y-1">
                      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
                        Sellers Under Review
                      </p>
                      <p className="font-mono text-3xl font-medium tabular-nums text-[var(--accent-ink)]">
                        {sellersUnderReview}
                      </p>
                      <p className="text-[11px] text-[var(--ink-2)]">
                        Out of {sellerRows.length} evaluated sellers
                      </p>
                    </div>

                    <div className="rounded-[18px] glass p-4 space-y-1">
                      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
                        Customers on Watch
                      </p>
                      <p className="font-mono text-3xl font-medium tabular-nums text-[var(--amber)]">
                        {customerRows.filter((r) => r.tier === 'WATCH').length}
                      </p>
                      <p className="text-[11px] text-[var(--ink-2)]">
                        Recency-weighted 90d window
                      </p>
                    </div>

                    <div className="rounded-[18px] glass p-4 space-y-1">
                      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
                        Verified Trusted ({riskView})
                      </p>
                      <p className="font-mono text-3xl font-medium tabular-nums text-[var(--sage)]">
                        {visibleRiskRows.filter((r) => r.tier === 'TRUSTED').length}
                      </p>
                      <p className="text-[11px] text-[var(--ink-2)]">
                        Rail breaks excluded from customer score
                      </p>
                    </div>
                  </div>

                  {riskLoading ? (
                    <div className="rounded-[22px] glass p-6 space-y-3">
                      <div className="h-10 rounded-xl skeleton" />
                      <div className="h-12 rounded-xl skeleton" />
                      <div className="h-12 rounded-xl skeleton" />
                    </div>
                  ) : riskError ? (
                    <div className="rounded-[22px] glass p-8 text-center space-y-3">
                      <p className="font-mono text-xs text-[var(--accent-ink)]">{riskError}</p>
                      <button
                        type="button"
                        onClick={() => void fetchRisk(consolePassword, true)}
                        className="px-4 py-2 rounded-[10px] bg-[var(--ink)] text-[var(--page)] text-xs font-mono cursor-pointer"
                      >
                        Retry
                      </button>
                    </div>
                  ) : visibleRiskRows.length === 0 ? (
                    <div className="rounded-[22px] glass p-10 text-center space-y-2">
                      <IconVerifiedSeal size={24} className="mx-auto text-[var(--ink-3)]" />
                      <h2 className="font-serif text-2xl text-[var(--ink)]">
                        No {riskView} trust profiles yet
                      </h2>
                      <p className="text-sm text-[var(--ink-2)]">
                        Switch to the Cases tab and click{' '}
                        <span className="font-mono">Reset demo</span> to generate orders and cases.
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-[22px] glass overflow-hidden">
                      <div className="overflow-x-auto archival-scroll">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-[var(--line)] bg-[var(--surface-2)] font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
                              <th className="py-3.5 px-4">Name</th>
                              <th className="py-3.5 px-4">Tier</th>
                              <th className="py-3.5 px-4 min-w-[160px]">Score</th>
                              <th className="py-3.5 px-4 text-right">Orders 90d</th>
                              <th className="py-3.5 px-4 text-right">Refunds 90d</th>
                              <th className="py-3.5 px-4">Reasons (click row to expand)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--line)] text-xs">
                            {visibleRiskRows.map((row) => {
                              const meta = TIER_META[row.tier];
                              const expanded = Boolean(expandedRiskIds[row.id]);
                              const clampedScore = Math.max(0, Math.min(100, Math.round(row.score)));

                              return (
                                <Fragment key={row.id}>
                                  <tr
                                    onClick={() =>
                                      setExpandedRiskIds((prev) => ({
                                        ...prev,
                                        [row.id]: !prev[row.id],
                                      }))
                                    }
                                    className="hover:bg-[rgba(250,247,240,0.65)] transition-colors cursor-pointer"
                                  >
                                    <td className="py-3.5 px-4 align-middle">
                                      <p className="font-medium text-[var(--ink)]">{row.name}</p>
                                      <p className="font-mono text-[10px] text-[var(--ink-3)]">
                                        {row.id}
                                      </p>
                                    </td>
                                    <td className="py-3.5 px-4 align-middle">
                                      <span
                                        className="inline-flex items-center px-2.5 py-1 rounded-md font-mono text-[10px] font-medium border whitespace-nowrap"
                                        style={{
                                          color: meta.color,
                                          background: meta.bg,
                                          borderColor: meta.border,
                                        }}
                                      >
                                        {meta.label}
                                      </span>
                                    </td>
                                    <td className="py-3.5 px-4 align-middle">
                                      <div className="flex items-center gap-2.5">
                                        <div className="flex-1 h-2 rounded-full bg-[rgba(24,26,29,0.08)] overflow-hidden">
                                          <div
                                            className="h-full rounded-full transition-all"
                                            style={{
                                              width: `${clampedScore}%`,
                                              background: meta.bar,
                                            }}
                                          />
                                        </div>
                                        <span className="font-mono tabular-nums text-[11px] font-medium text-[var(--ink)] w-7 text-right">
                                          {clampedScore}
                                        </span>
                                      </div>
                                    </td>
                                    <td className="py-3.5 px-4 align-middle text-right font-mono tabular-nums text-[var(--ink)]">
                                      {row.orders90}
                                    </td>
                                    <td className="py-3.5 px-4 align-middle text-right font-mono tabular-nums text-[var(--ink)]">
                                      {row.refunds90}
                                    </td>
                                    <td className="py-3.5 px-4 align-middle text-[var(--ink-2)] max-w-[320px]">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="truncate">
                                          {row.reasons[0] ?? 'No signals recorded'}
                                        </span>
                                        <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0">
                                          {expanded
                                            ? 'Hide'
                                            : row.reasons.length > 1
                                              ? `+${row.reasons.length - 1} more`
                                              : 'Details'}
                                        </span>
                                      </div>
                                    </td>
                                  </tr>
                                  {expanded && (
                                    <tr className="bg-[var(--surface-2)]">
                                      <td colSpan={6} className="px-5 py-3.5">
                                        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-3)] mb-2">
                                          All signals for {row.name} ({row.id})
                                        </p>
                                        <ul className="space-y-1 text-xs text-[var(--ink-2)] list-disc list-inside">
                                          {row.reasons.map((reason, idx) => (
                                            <li key={idx} className="font-mono text-[11px]">
                                              {reason}
                                            </li>
                                          ))}
                                        </ul>
                                      </td>
                                    </tr>
                                  )}
                                </Fragment>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  <footer className="flex items-center justify-between px-2 pt-1 text-xs font-mono text-[var(--ink-3)]">
                    <span>Scores are advisory. Humans decide.</span>
                    <span>Weighted 60-day half-life · Payment-rail breaks excluded for shoppers</span>
                  </footer>
                </section>
              )}
            </div>
          )}
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}

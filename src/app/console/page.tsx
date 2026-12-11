'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { NavBar } from '@/components/nav-bar';
import { SiteFooter } from '@/components/site-footer';
import {
  IconArrowUpRight,
  IconBreak,
  IconDeadline,
  IconDossier,
  IconExport,
  IconLoupe,
  IconReset,
  IconStamp,
  IconVerifiedSeal,
} from '@/components/icons';
import {
  BREAK_META,
  BRIEF_FACTS,
  formatInr,
  PARTY_META,
  STATUS_LABELS,
  type BreakType,
} from '@/lib/refundos-engine';
import { useRefundOS } from '@/lib/refundos-store';

type QueueFilter = 'all' | BreakType | 'overdue' | 'resolved';

export default function ConsolePage() {
  const {
    cases,
    sendEscalation,
    confirmCredit,
    toggleOverdueDemo,
    exportAuditTrail,
    resetDemoData,
  } = useRefundOS();

  const [tab, setTab] = useState<'agent' | 'operations'>('agent');
  const [filter, setFilter] = useState<QueueFilter>('all');
  const [selectedId, setSelectedId] = useState<string>('RF-2026-4999');
  const [utrInput, setUtrInput] = useState('634590128841');
  const [actionFeedback, setActionFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const filteredCases = useMemo(() => {
    return cases.filter((c) => {
      if (filter === 'all') return true;
      if (filter === 'overdue') return c.overdue && c.status !== 'resolved';
      if (filter === 'resolved') return c.status === 'resolved';
      return c.ruleMatch.breakType === filter;
    });
  }, [cases, filter]);

  const activeCase =
    filteredCases.find((c) => c.id === selectedId) ??
    cases.find((c) => c.id === selectedId) ??
    cases[0];

  // Operations breakdowns computed from live cases
  const opsSummary = useMemo(() => {
    const byBreak: Record<BreakType, number> = {
      paid_not_credited: 0,
      no_reference: 0,
      stuck_settlement: 0,
      duplicate_debit: 0,
    };
    const byParty: Record<string, number> = {};
    let overdueCount = 0;
    let resolvedCount = 0;
    let totalValue = 0;

    for (const c of cases) {
      byBreak[c.ruleMatch.breakType] += 1;
      const partyName = c.parties.find((p) => p.party === c.ruleMatch.holdingParty)?.name ?? 'Unknown';
      byParty[partyName] = (byParty[partyName] ?? 0) + 1;
      if (c.overdue && c.status !== 'resolved') overdueCount += 1;
      if (c.status === 'resolved') resolvedCount += 1;
      totalValue += c.amountInr;
    }

    return { byBreak, byParty, overdueCount, resolvedCount, totalValue };
  }, [cases]);

  const handleConfirmCredit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = confirmCredit(activeCase.id, utrInput);
    setActionFeedback({ ok: res.ok, text: res.message });
  };

  return (
    <div className="min-h-screen flex flex-col">
      <NavBar />

      <main className="flex-1 pt-28 pb-24 px-6 sm:px-10">
        <div className="max-w-7xl mx-auto space-y-8">
          {/* Masthead & Mode Switcher */}
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 border-b border-[var(--line)]">
            <div className="space-y-2">
              <h1 className="font-serif text-4xl sm:text-5xl leading-[1.02] tracking-[-0.025em] text-[var(--ink)]">
                Support &amp; Clearinghouse{' '}
                <span className="italic text-[var(--accent)]">Operations</span>
              </h1>
              <p className="text-sm sm:text-base text-[var(--ink-2)]">
                Inspect deterministic breaks, dispatch one-action deadline escalations, and export
                audit trails. Gateway &amp; bank events are simulated and labelled.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {/* Segmented Tab Switcher */}
              <div className="inline-flex p-1 rounded-xl glass-inset">
                <button
                  type="button"
                  onClick={() => setTab('agent')}
                  className={`px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    tab === 'agent'
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                      : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                  }`}
                >
                  Agent Workbench ({cases.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTab('operations')}
                  className={`px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    tab === 'operations'
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                      : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                  }`}
                >
                  Operations Queue
                </button>
              </div>

              <button
                type="button"
                onClick={() => exportAuditTrail()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface)] text-xs font-mono text-[var(--ink)] hover:border-[var(--ink)] transition-colors cursor-pointer"
              >
                <IconExport size={14} />
                <span>Export All Audit JSON</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  resetDemoData();
                  setActionFeedback({ ok: true, text: 'Demo queue reset to baseline.' });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[10px] border border-[var(--line)] text-xs font-mono text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
                title="Reset demo state"
              >
                <IconReset size={14} />
                <span>Reset</span>
              </button>
            </div>
          </div>

          {tab === 'agent' ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Left Queue Column */}
              <div className="lg:col-span-4 space-y-4">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['all', 'All'],
                      ['paid_not_credited', 'Paid, not credited'],
                      ['no_reference', 'No ref'],
                      ['stuck_settlement', 'Stuck'],
                      ['duplicate_debit', 'Duplicate'],
                      ['overdue', 'Overdue'],
                      ['resolved', 'Resolved'],
                    ] as [QueueFilter, string][]
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setFilter(key)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono border transition-colors cursor-pointer ${
                        filter === key
                          ? 'bg-[var(--ink)] text-[var(--page)] border-[var(--ink)]'
                          : 'bg-[var(--surface)] text-[var(--ink-2)] border-[var(--line)] hover:border-[var(--line-strong)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="space-y-2.5">
                  {filteredCases.length === 0 ? (
                    <div className="rounded-2xl p-6 bg-[var(--surface)] border border-[var(--line)] text-center space-y-2">
                      <IconLoupe size={22} className="mx-auto text-[var(--ink-3)]" />
                      <p className="font-serif text-xl text-[var(--ink)]">No cases in this filter</p>
                      <button
                        type="button"
                        onClick={() => setFilter('all')}
                        className="text-xs font-mono text-[var(--accent-ink)] underline cursor-pointer"
                      >
                        Show all cases
                      </button>
                    </div>
                  ) : (
                    filteredCases.map((c) => {
                      const active = c.id === activeCase.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setSelectedId(c.id);
                            setActionFeedback(null);
                          }}
                          className={`w-full text-left rounded-2xl p-4 border transition-all cursor-pointer ${
                            active
                              ? 'bg-[var(--surface)] border-[var(--ink)] shadow-[var(--shadow-paper)]'
                              : 'bg-[rgba(250,247,240,0.65)] border-[var(--line)] hover:border-[var(--line-strong)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs font-medium text-[var(--ink)]">
                              #{c.id}
                            </span>
                            <span className="font-mono text-xs font-medium text-[var(--ink)] tabular-nums">
                              {formatInr(c.amountInr)}
                            </span>
                          </div>
                          <div className="text-sm font-medium text-[var(--ink)] mt-1">
                            {c.customerName} · {c.itemName}
                          </div>
                          <div className="flex items-center justify-between gap-2 mt-2.5">
                            <span className="font-mono text-[10px] text-[var(--accent-ink)]">
                              {BREAK_META[c.ruleMatch.breakType].shortTitle}
                            </span>
                            <span
                              className={`font-mono text-[10px] px-2 py-0.5 rounded ${
                                c.status === 'resolved'
                                  ? 'bg-[var(--sage-soft)] text-[var(--sage)]'
                                  : c.overdue
                                    ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                                    : 'bg-[var(--surface-2)] text-[var(--ink-2)]'
                              }`}
                            >
                              {c.overdue && c.status !== 'resolved'
                                ? 'OVERDUE'
                                : STATUS_LABELS[c.status]}
                            </span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Right Case Workbench */}
              <div className="lg:col-span-8 space-y-6">
                <div className="rounded-[24px] bg-[var(--surface)] border border-[var(--line-strong)] p-6 sm:p-8 shadow-[var(--shadow-paper)] space-y-6">
                  {/* Top Header */}
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[var(--line)]">
                    <div>
                      <div className="flex items-center gap-2 font-mono text-xs text-[var(--ink-3)]">
                        <IconDossier size={16} active className="text-[var(--accent)]" />
                        <span>
                          {activeCase.id} · {activeCase.orderId} · {activeCase.customerEmail}
                        </span>
                      </div>
                      <h2 className="font-serif text-3xl text-[var(--ink)] mt-1">
                        {activeCase.customerName} — {formatInr(activeCase.amountInr)}
                      </h2>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => exportAuditTrail(activeCase.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--line)] text-xs font-mono text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
                      >
                        <IconExport size={13} />
                        <span>Case Audit JSON</span>
                      </button>
                      <Link
                        href="/customer"
                        data-label="Customer Live Status"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--line)] text-xs font-mono text-[var(--ink-2)] hover:text-[var(--ink)]"
                      >
                        <span>Customer View</span>
                        <IconArrowUpRight size={13} />
                      </Link>
                    </div>
                  </div>

                  {/* Deterministic Break & Rule Box */}
                  <div className="rounded-2xl p-5 bg-[var(--surface-2)] border border-[var(--line-strong)] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <IconBreak size={16} className="text-[var(--accent)]" />
                        <span className="font-mono text-xs font-medium text-[var(--accent-ink)]">
                          {BREAK_META[activeCase.ruleMatch.breakType].label}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-[var(--ink-2)]">
                        {activeCase.ruleMatch.ruleId} · {activeCase.ruleMatch.version} · Effective{' '}
                        {activeCase.ruleMatch.effectiveDate}
                      </span>
                    </div>
                    <p className="text-sm text-[var(--ink)] leading-relaxed">
                      {activeCase.ruleMatch.contradictionSummary}
                    </p>
                    <div className="text-[11px] font-mono text-[var(--ink-3)]">
                      Source: {activeCase.ruleMatch.sourceCitation}
                    </div>
                  </div>

                  {/* Side-by-Side Evidence */}
                  <div className="space-y-3">
                    <h3 className="font-mono text-xs uppercase tracking-[0.14em] text-[var(--ink-3)]">
                      Verified Evidence &amp; Extraction Trail
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {activeCase.evidence.map((ev) => (
                        <div
                          key={ev.id}
                          className="rounded-xl p-4 border border-[var(--line)] bg-[var(--page)] space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-[var(--ink)]">{ev.title}</span>
                            <span className="font-mono text-[10px] text-[var(--ink-3)]">
                              {Math.round(ev.confidence * 100)}% conf.
                            </span>
                          </div>
                          <p className="font-mono text-[11px] text-[var(--ink-2)] leading-relaxed">
                            {ev.rawSnippet}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* One-Action Escalation + Credit Confirmation Controls */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2 border-t border-[var(--line)]">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs uppercase tracking-[0.12em] text-[var(--ink-3)]">
                          One-Action Escalation
                        </span>
                        <span className="font-mono text-[11px] text-[var(--amber)] inline-flex items-center gap-1">
                          <IconDeadline size={13} />
                          {activeCase.escalation.deadlineLabel}
                        </span>
                      </div>
                      <pre className="whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-[var(--ink-2)] bg-[var(--surface-2)] p-3.5 rounded-xl border border-[var(--line)] max-h-40 overflow-y-auto archival-scroll">
                        {activeCase.escalation.body}
                      </pre>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            sendEscalation(activeCase.id);
                            setActionFeedback({
                              ok: true,
                              text: `Escalation sent to ${activeCase.escalation.recipientDesk}.`,
                            });
                          }}
                          disabled={activeCase.status === 'resolved'}
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[10px] bg-[var(--accent)] text-[var(--surface)] text-xs font-medium hover:bg-[var(--accent-hover)] transition-colors cursor-pointer disabled:opacity-45"
                        >
                          <IconStamp size={15} />
                          <span>
                            {activeCase.escalation.sentAt ? 'Re-send Escalation' : 'Send Escalation'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleOverdueDemo(activeCase.id)}
                          disabled={activeCase.status === 'resolved'}
                          className="px-3 py-2.5 rounded-[10px] border border-[var(--line-strong)] text-xs font-mono text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer disabled:opacity-45"
                        >
                          {activeCase.overdue ? 'Clear Overdue' : 'Simulate Deadline Elapsed'}
                        </button>
                      </div>
                    </div>

                    <form onSubmit={handleConfirmCredit} className="space-y-3">
                      <span className="block font-mono text-xs uppercase tracking-[0.12em] text-[var(--ink-3)]">
                        Close Loop on Confirmed Credit
                      </span>
                      <p className="text-xs text-[var(--ink-2)] leading-relaxed">
                        RefundOS closes a case only when a valid 12–22 character NPCI UTR/RRN is
                        confirmed at the issuing bank.
                      </p>
                      <input
                        value={utrInput}
                        onChange={(e) => setUtrInput(e.target.value)}
                        placeholder="Enter 12+ digit UTR (e.g. 634590128841)"
                        className="w-full h-10 px-3 rounded-xl glass-inset font-mono text-xs text-[var(--ink)]"
                      />
                      <button
                        type="submit"
                        disabled={activeCase.status === 'resolved'}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[10px] bg-[var(--ink)] text-[var(--page)] text-xs font-medium hover:bg-[var(--sage)] transition-colors cursor-pointer disabled:opacity-45"
                      >
                        <IconVerifiedSeal size={15} />
                        <span>
                          {activeCase.status === 'resolved'
                            ? 'Credit Confirmed'
                            : 'Verify UTR & Close Case'}
                        </span>
                      </button>
                    </form>
                  </div>

                  {actionFeedback && (
                    <div
                      role="status"
                      className={`rounded-xl p-3 text-xs font-mono border ${
                        actionFeedback.ok
                          ? 'bg-[var(--sage-soft)] border-[rgba(42,107,79,0.24)] text-[var(--sage)]'
                          : 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-ink)]'
                      }`}
                    >
                      {actionFeedback.text}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* Operations Intelligence Tab */
            <div className="space-y-8">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'Active Queue Value', val: formatInr(opsSummary.totalValue) },
                  { label: 'Cases Tracked (Sample)', val: String(cases.length) },
                  { label: 'Overdue Escalations', val: String(opsSummary.overdueCount) },
                  { label: 'Closed on Confirmed Credit', val: String(opsSummary.resolvedCount) },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-2xl p-5 bg-[var(--surface)] border border-[var(--line-strong)]"
                  >
                    <div className="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--ink-3)]">
                      {stat.label}
                    </div>
                    <div className="font-serif text-4xl text-[var(--ink)] mt-2 tabular-nums">
                      {stat.val}
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                {/* Breakdown by Break Type */}
                <div className="lg:col-span-6 rounded-[24px] bg-[var(--surface)] border border-[var(--line-strong)] p-7 space-y-5">
                  <h2 className="font-serif text-2xl text-[var(--ink)]">
                    Queue by Break Type (Synthetic Set)
                  </h2>
                  <div className="space-y-4">
                    {(Object.keys(BREAK_META) as BreakType[]).map((b) => {
                      const count = opsSummary.byBreak[b];
                      const pct = Math.round((count / Math.max(1, cases.length)) * 100);
                      return (
                        <div key={b} className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-[var(--ink)]">
                              {BREAK_META[b].shortTitle}
                            </span>
                            <span className="font-mono text-[var(--ink-2)]">
                              {count} case{count === 1 ? '' : 's'} ({pct}%)
                            </span>
                          </div>
                          <div className="h-2.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[var(--accent)] transition-all duration-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Holding Parties & Pilot Targets */}
                <div className="lg:col-span-6 rounded-[24px] bg-[var(--surface)] border border-[var(--line-strong)] p-7 space-y-5">
                  <h2 className="font-serif text-2xl text-[var(--ink)]">
                    Parties Holding Funds &amp; Pilot Targets
                  </h2>
                  <div className="divide-y divide-[var(--line)] text-sm">
                    {Object.entries(opsSummary.byParty).map(([party, count]) => (
                      <div key={party} className="py-2.5 flex items-center justify-between">
                        <span className="text-[var(--ink)]">{party}</span>
                        <span className="font-mono text-xs text-[var(--accent-ink)]">
                          {count} active break{count === 1 ? '' : 's'}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="pt-3 border-t border-[var(--line)] space-y-1.5">
                    <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
                      PILOT BASELINE METRICS TO MEASURE
                    </span>
                    <p className="text-xs text-[var(--ink-2)] leading-relaxed">
                      {BRIEF_FACTS.pilotMetrics.map((m) => m.name).join(' · ')}.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}

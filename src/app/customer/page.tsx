'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { CustomerResolutionPanel } from '@/components/customer-resolution-report';
import { buildCustomerResolutionReport } from '@/lib/resolution-calendar';
import { NavBar } from '@/components/nav-bar';
import { SiteFooter } from '@/components/site-footer';
import {
  IconArrowUpRight,
  IconBreak,
  IconDeadline,
  IconDossier,
  IconUploadReceipt,
  IconVerifiedSeal,
} from '@/components/icons';
import {
  BREAK_META,
  formatInr,
  PARTY_META,
  STATUS_LABELS,
  type BreakType,
} from '@/lib/dueback-engine';
import { useDueback } from '@/lib/dueback-store';

export default function CustomerPage() {
  const { cases, addCustomerEvidence, createCustomerCase } = useDueback();
  const [selectedId, setSelectedId] = useState<string>('RF-2026-4999');
  const [evidenceText, setEvidenceText] = useState('');
  const [evidenceMsg, setEvidenceMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showNewForm, setShowNewForm] = useState(false);
  const [reportNow, setReportNow] = useState<Date | null>(null);

  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => setReportNow(new Date()));
    const timer = window.setInterval(() => {
      setReportNow(new Date());
    }, 30000);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearInterval(timer);
    };
  }, []);

  // New case intake state
  const [newOrder, setNewOrder] = useState('ORD-91044');
  const [newName, setNewName] = useState('Kavya Menon');
  const [newItem, setNewItem] = useState('Linen Desk Chair');
  const [newAmount, setNewAmount] = useState('7499');
  const [newBreak, setNewBreak] = useState<BreakType>('paid_not_credited');
  const [newEvidence, setNewEvidence] = useState(
    '08 Dec DR Rs 7,499.00 BAZAARNORTH · Seller marked paid, no credit in bank.'
  );

  const activeCase = cases.find((c) => c.id === selectedId) ?? cases[0];
  const resolutionReport = useMemo(
    () => buildCustomerResolutionReport(activeCase, reportNow ?? new Date(activeCase.createdAt)),
    [activeCase, reportNow]
  );

  const handleAttachEvidence = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addCustomerEvidence(activeCase.id, evidenceText, 'Shopper Statement / SMS');
    setEvidenceMsg({ ok: res.ok, text: res.message });
    if (res.ok) setEvidenceText('');
  };

  const handleCreateCase = (e: React.FormEvent) => {
    e.preventDefault();
    const created = createCustomerCase({
      orderId: newOrder,
      customerName: newName,
      itemName: newItem,
      amountInr: Number(newAmount) || 4999,
      breakType: newBreak,
      evidenceText: newEvidence,
    });
    setSelectedId(created.id);
    setShowNewForm(false);
    setEvidenceMsg({
      ok: true,
      text: `Case #${created.id} opened and break detected (${BREAK_META[newBreak].shortTitle}).`,
    });
  };

  return (
    <div className="min-h-screen flex flex-col">
      <NavBar />

      <main className="flex-1 pt-28 pb-24 px-6 sm:px-10">
        <div className="max-w-6xl mx-auto space-y-10">
          {/* Masthead */}
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-8 border-b border-[var(--line)]">
            <div className="space-y-2">
              <h1 className="font-serif text-4xl sm:text-6xl leading-[0.98] tracking-[-0.025em] text-[var(--ink)]">
                Where your refund{' '}
                <span className="italic text-[var(--accent)]">is right now.</span>
              </h1>
              <p className="text-base text-[var(--ink-2)] max-w-[56ch]">
                Embedded marketplace support view. Track each party along the chain, attach bank
                proof without repeating your story, and see the active escalation deadline.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => setShowNewForm((v) => !v)}
                className="px-4 py-2.5 rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)] hover:border-[var(--ink)] transition-colors cursor-pointer"
              >
                {showNewForm ? 'Back to Active Case' : '+ Raise Stuck Refund'}
              </button>
              <Link
                href="/console"
                data-label="Agent & Operations Console"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[10px] bg-[var(--ink)] text-[var(--page)] text-sm font-medium hover:bg-[var(--accent)] transition-colors"
              >
                <span>Switch to Agent Desk</span>
                <IconArrowUpRight size={15} />
              </Link>
            </div>
          </div>

          {/* Case Switcher Strip */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 archival-scroll">
            {cases.map((c) => {
              const active = c.id === activeCase.id && !showNewForm;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(c.id);
                    setShowNewForm(false);
                    setEvidenceMsg(null);
                  }}
                  className={`shrink-0 px-3.5 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--surface)] border-[var(--ink)] shadow-xs'
                      : 'bg-transparent border-[var(--line)] hover:border-[var(--line-strong)]'
                  }`}
                >
                  <div className="font-mono text-[11px] text-[var(--ink-3)]">
                    #{c.id} · {formatInr(c.amountInr)}
                  </div>
                  <div className="text-xs font-medium text-[var(--ink)] mt-0.5">
                    {c.customerName}
                  </div>
                </button>
              );
            })}
          </div>

          {showNewForm ? (
            <form
              onSubmit={handleCreateCase}
              className="rounded-[24px] bg-[var(--surface)] border border-[var(--line-strong)] p-7 sm:p-9 shadow-[var(--shadow-paper)] space-y-6 max-w-3xl"
            >
              <div className="space-y-1">
                <h2 className="font-serif text-3xl text-[var(--ink)]">
                  Raise a stuck refund case
                </h2>
                <p className="text-sm text-[var(--ink-2)]">
                  The deterministic rules engine classifies the break immediately from your order and
                  bank evidence.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="space-y-1.5 text-xs font-mono text-[var(--ink-2)]">
                  <span>ORDER ID</span>
                  <input
                    required
                    value={newOrder}
                    onChange={(e) => setNewOrder(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl glass-inset text-sm text-[var(--ink)]"
                  />
                </label>
                <label className="space-y-1.5 text-xs font-mono text-[var(--ink-2)]">
                  <span>CUSTOMER NAME</span>
                  <input
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl glass-inset text-sm text-[var(--ink)]"
                  />
                </label>
                <label className="space-y-1.5 text-xs font-mono text-[var(--ink-2)]">
                  <span>ITEM</span>
                  <input
                    required
                    value={newItem}
                    onChange={(e) => setNewItem(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl glass-inset text-sm text-[var(--ink)]"
                  />
                </label>
                <label className="space-y-1.5 text-xs font-mono text-[var(--ink-2)]">
                  <span>AMOUNT (INR)</span>
                  <input
                    required
                    type="number"
                    min={1}
                    value={newAmount}
                    onChange={(e) => setNewAmount(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl glass-inset text-sm text-[var(--ink)]"
                  />
                </label>
              </div>

              <label className="block space-y-1.5 text-xs font-mono text-[var(--ink-2)]">
                <span>WHAT HAPPENED? (BREAK SCENARIO)</span>
                <select
                  value={newBreak}
                  onChange={(e) => setNewBreak(e.target.value as BreakType)}
                  className="w-full h-11 px-3.5 rounded-xl glass-inset text-sm text-[var(--ink)]"
                >
                  {(Object.keys(BREAK_META) as BreakType[]).map((k) => (
                    <option key={k} value={k}>
                      {BREAK_META[k].label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1.5 text-xs font-mono text-[var(--ink-2)]">
                <span>BANK SMS / STATEMENT TEXT</span>
                <textarea
                  rows={3}
                  value={newEvidence}
                  onChange={(e) => setNewEvidence(e.target.value)}
                  className="w-full px-3.5 py-3 rounded-xl glass-inset text-sm text-[var(--ink)]"
                />
              </label>

              <button
                type="submit"
                className="px-5 py-3 rounded-[10px] bg-[var(--accent)] text-[var(--surface)] text-sm font-medium hover:bg-[var(--accent-hover)] transition-colors cursor-pointer"
              >
                Assemble Case File &amp; Detect Break
              </button>
            </form>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Left Column: Live Status Dossier + 5-Party Chain */}
              <div className="lg:col-span-7 space-y-6">
                {/* Summary Banner */}
                <div className="rounded-[24px] bg-[var(--surface)] border border-[var(--line-strong)] p-6 sm:p-8 shadow-[var(--shadow-paper)] space-y-6">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2 font-mono text-xs text-[var(--ink-3)]">
                        <IconDossier size={16} active className="text-[var(--accent)]" />
                        <span>
                          CASE #{activeCase.id} · {activeCase.orderId}
                        </span>
                      </div>
                      <h2 className="font-serif text-3xl sm:text-4xl text-[var(--ink)] mt-1">
                        {activeCase.itemName}
                      </h2>
                      <p className="text-sm text-[var(--ink-2)] mt-1">
                        Shopper: {activeCase.customerName} · {activeCase.daysElapsed} days since
                        initiation
                      </p>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-3xl font-medium text-[var(--ink)] tabular-nums">
                        {formatInr(activeCase.amountInr)}
                      </div>
                      <span
                        className={`inline-block mt-1 font-mono text-[11px] uppercase tracking-[0.12em] px-2.5 py-1 rounded-md border ${
                          activeCase.status === 'resolved'
                            ? 'bg-[var(--sage-soft)] border-[rgba(42,107,79,0.24)] text-[var(--sage)]'
                            : 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-ink)]'
                        }`}
                      >
                        {STATUS_LABELS[activeCase.status]}
                      </span>
                    </div>
                  </div>

                  {/* Plain-language Status */}
                  <div className="rounded-2xl p-5 bg-[var(--surface-2)] border border-[var(--line)] space-y-2">
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
                      <span>PLAIN-LANGUAGE SUMMARY</span>
                      <span>
                        HOLDING PARTY: {PARTY_META[activeCase.ruleMatch.holdingParty].label}
                      </span>
                    </div>
                    <p className="text-[15px] leading-relaxed text-[var(--ink)]">
                      {activeCase.plainLanguageSummary}
                    </p>
                    <div className="pt-2 flex flex-wrap items-center gap-4 text-xs font-mono text-[var(--ink-2)]">
                      <span className="inline-flex items-center gap-1.5">
                        <IconDeadline size={14} className="text-[var(--amber)]" />
                        {activeCase.escalation.deadlineLabel}
                      </span>
                      <span>·</span>
                      <span>
                        Rule: {activeCase.ruleMatch.ruleId} ({activeCase.ruleMatch.version})
                      </span>
                    </div>
                  </div>

                  {/* 3 Separated States */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {[
                      { label: '1. Initiated', data: activeCase.threeStates.initiated },
                      { label: '2. Processed', data: activeCase.threeStates.processed },
                      { label: '3. Credited', data: activeCase.threeStates.credited },
                    ].map((st) => (
                      <div
                        key={st.label}
                        className={`rounded-xl p-4 border ${
                          st.data.done
                            ? 'bg-[var(--sage-soft)] border-[rgba(42,107,79,0.22)]'
                            : 'bg-[var(--accent-soft)] border-[var(--accent-border)]'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-xs font-medium text-[var(--ink)]">
                            {st.label}
                          </span>
                          {st.data.done ? (
                            <IconVerifiedSeal size={15} className="text-[var(--sage)]" />
                          ) : (
                            <IconBreak size={15} className="text-[var(--accent)]" />
                          )}
                        </div>
                        <p className="text-xs text-[var(--ink-2)] mt-2 leading-relaxed">
                          {st.data.note}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 5-Party Chain */}
                <div className="rounded-[24px] bg-[var(--surface)] border border-[var(--line-strong)] p-6 sm:p-8 shadow-[var(--shadow-paper)] space-y-5">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="font-serif text-2xl text-[var(--ink)]">
                      Five-Party Ledger Trail
                    </h3>
                    <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
                      Gateway &amp; Bank Feeds Simulated
                    </span>
                  </div>

                  <div className="divide-y divide-[var(--line)]">
                    {activeCase.parties.map((p, i) => (
                      <div key={p.party} className="py-4 first:pt-0 last:pb-0 flex items-start justify-between gap-4">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[11px] text-[var(--ink-3)]">
                              0{i + 1}
                            </span>
                            <span className="font-medium text-sm text-[var(--ink)]">
                              {PARTY_META[p.party].label}
                            </span>
                            <span className="font-mono text-xs text-[var(--ink-2)]">
                              · {p.name}
                            </span>
                            {p.proofStrength === 'contradiction' && (
                              <span className="font-mono text-[10px] uppercase px-2 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent-ink)]">
                                Break Point
                              </span>
                            )}
                          </div>
                          <p className="text-sm text-[var(--ink-2)]">{p.claim}</p>
                        </div>
                        <div className="text-right shrink-0">
                          {p.referenceCode && (
                            <div className="font-mono text-xs text-[var(--ink)]">
                              {p.referenceCode}
                            </div>
                          )}
                          <div className="font-mono text-[10px] text-[var(--ink-3)] mt-0.5">
                            {p.timestamp}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Real-Time Fault, Contact Routing & Calendar ETA Report */}
                <div className="rounded-[24px] bg-[var(--surface)] border border-[var(--line-strong)] p-6 sm:p-8 shadow-[var(--shadow-paper)] space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="font-serif text-2xl text-[var(--ink)]">
                      Fault Attribution &amp; Calendar Resolution Report
                    </h3>
                    <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
                      Live · IST Bank &amp; Dept Calendar
                    </span>
                  </div>
                  <CustomerResolutionPanel report={resolutionReport} />
                </div>
              </div>

              {/* Right Column: Evidence Upload & Append-Only Timeline */}
              <div className="lg:col-span-5 space-y-6">
                <form
                  onSubmit={handleAttachEvidence}
                  className="rounded-[24px] bg-[var(--surface)] border border-[var(--line-strong)] p-6 sm:p-7 shadow-[var(--shadow-paper)] space-y-4"
                >
                  <div className="flex items-center gap-2.5">
                    <IconUploadReceipt size={18} active className="text-[var(--accent)]" />
                    <h3 className="font-serif text-2xl text-[var(--ink)]">
                      Add Bank SMS or UTR
                    </h3>
                  </div>
                  <p className="text-xs text-[var(--ink-2)] leading-relaxed">
                    Paste a bank statement line or SMS. If a valid 12–22 character credit UTR
                    matching {formatInr(activeCase.amountInr)} is detected, Dueback closes the case
                    with proof.
                  </p>

                  <textarea
                    rows={3}
                    value={evidenceText}
                    onChange={(e) => setEvidenceText(e.target.value)}
                    placeholder={`e.g. 11 Dec CR ${formatInr(activeCase.amountInr)} via UTR 634590128841`}
                    className="w-full rounded-xl glass-inset px-3.5 py-2.5 text-sm font-mono text-[var(--ink)] placeholder:text-[var(--ink-3)] resize-none"
                  />

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="submit"
                      className="px-4 py-2.5 rounded-[10px] bg-[var(--ink)] text-[var(--page)] text-xs font-medium hover:bg-[var(--accent)] transition-colors cursor-pointer"
                    >
                      Extract &amp; Attach Evidence
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEvidenceText(
                          `11 Dec CR ${formatInr(activeCase.amountInr)} REF 634590128841 BAZAARNORTH REFUND`
                        )
                      }
                      className="px-3 py-2.5 rounded-[10px] border border-[var(--line)] text-xs font-mono text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      Fill Sample Credit SMS
                    </button>
                  </div>

                  {evidenceMsg && (
                    <div
                      role="status"
                      className={`rounded-xl p-3 text-xs font-mono border ${
                        evidenceMsg.ok
                          ? 'bg-[var(--sage-soft)] border-[rgba(42,107,79,0.22)] text-[var(--sage)]'
                          : 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-ink)]'
                      }`}
                    >
                      {evidenceMsg.text}
                    </div>
                  )}
                </form>

                {/* Append-Only Case Audit Trail */}
                <div className="rounded-[24px] bg-[var(--surface)] border border-[var(--line-strong)] p-6 sm:p-7 shadow-[var(--shadow-paper)] space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-serif text-2xl text-[var(--ink)]">Live Case Timeline</h3>
                    <span className="font-mono text-[10px] text-[var(--ink-3)]">
                      {activeCase.eventLog.length} LOGGED EVENTS
                    </span>
                  </div>

                  <div className="space-y-4">
                    {activeCase.eventLog
                      .slice()
                      .reverse()
                      .map((ev) => (
                        <div
                          key={ev.id}
                          className="relative pl-5 border-l border-[var(--line-strong)] space-y-1"
                        >
                          <span
                            className="absolute -left-[4.5px] top-1.5 w-2 h-2 rounded-full bg-[var(--accent)]"
                            aria-hidden="true"
                          />
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-[var(--ink)]">
                              {ev.action}
                            </span>
                            <span className="font-mono text-[10px] text-[var(--ink-3)]">
                              {ev.timestamp}
                            </span>
                          </div>
                          <p className="text-xs text-[var(--ink-2)] leading-relaxed">{ev.detail}</p>
                        </div>
                      ))}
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

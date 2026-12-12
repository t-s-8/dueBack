'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { gsap, prefersReducedMotion } from '@/motion/gsap';
import { afterIntro } from '@/motion/intro-gate';
import { scrollToTarget } from '@/motion/smooth-scroll';
import { Chapter, type Build } from '@/motion/chapter';
import { FillText } from '@/motion/text';
import { NavBar } from './nav-bar';
import { SiteFooter } from './site-footer';
import {
  IconArrow,
  IconArrowUpRight,
  IconBank,
  IconBreak,
  IconChain,
  IconDeadline,
  IconDossier,
  IconLoupe,
  IconStamp,
  IconUploadReceipt,
  IconVerifiedSeal,
} from './icons';
import {
  BREAK_META,
  BRIEF_FACTS,
  formatInr,
  PARTY_META,
  STATUS_LABELS,
  type BreakType,
} from '@/lib/dueback-engine';
import { useDueback } from '@/lib/dueback-store';

const CHAPTER_NAV = [
  { id: 'hero', code: '01', label: 'Folio' },
  { id: 'real-evidence', code: '02', label: 'Real Cases' },
  { id: 'blind-chain', code: '03', label: 'Blind Chain' },
  { id: 'three-states', code: '04', label: 'Three States' },
  { id: 'live-proof', code: '05', label: 'Live Case' },
  { id: 'deterministic', code: '06', label: 'Rules Engine' },
  { id: 'scale-trust', code: '07', label: 'Scale & Proof' },
];

const REAL_SCREENSHOTS = [
  {
    id: '01',
    src: '/evidence/amazon-refund-in-progress.jpg',
    alt: 'Real marketplace screenshot showing Refund in progress with no timeline or UTR',
    tag: 'Indefinite Progress',
    seenInApp: '"Refund in progress" — no UTR, no bank name, no deadline.',
    duebackFix: 'Separates Initiated ≠ Processed ≠ Credited and names the Acquiring Bank.',
  },
  {
    id: '02',
    src: '/evidence/amazon-return-lost.jpg',
    alt: 'Real marketplace screenshot showing Return may be lost in-transit',
    tag: 'Blame Shifting',
    seenInApp: '"Return not received: likely lost in-transit. Customer Service can help."',
    duebackFix: 'Verifies courier pickup vs. seller ERP vs. gateway rail before blaming the shopper.',
  },
  {
    id: '03',
    src: '/evidence/amazon-refund-delayed.jpg',
    alt: 'Real marketplace screenshot showing Refund issuance is delayed',
    tag: 'No Statutory Clock',
    seenInApp: '"Delayed: We are working on it. Your refund will be available soon."',
    duebackFix: 'Fires RULE-PNC-04 / RULE-STUCK-03 with a 48-hour statutory escalation countdown.',
  },
];

const CLI_COMMAND = 'node ../../packages/cli/index.js init';

type StackPreset = 'nextjs' | 'node' | 'fastapi';

const INTEGRATION_PROMPTS: Record<StackPreset, { label: string; prompt: string }> = {
  nextjs: {
    label: 'Next.js + Supabase',
    prompt: `Integrate Dueback refund resolution into my Next.js App Router + Supabase store:
1. Env (.env.local): Add DUEBACK_URL=http://localhost:3000 and DUEBACK_SECRET=<your_secret> (never expose to client).
2. Backend (app/api/dueback/cancel/route.ts): On order cancellation, call POST $DUEBACK_URL/api/v1/refunds with { orderId, amount, status: "initiated" } and POST $DUEBACK_URL/api/v1/sessions with { orderId } using Authorization: Bearer $DUEBACK_SECRET.
3. Database: Store the returned token/case reference alongside the order row in Supabase.
4. UI (components/DuebackStatus.tsx): Render <iframe src="$DUEBACK_URL/embed?token=..." /> under "Refund tracker" on the My Orders page.`,
  },
  node: {
    label: 'Node / Express',
    prompt: `Integrate Dueback into my Node/Express + Postgres backend and React frontend:
1. Env (.env): Add DUEBACK_URL and DUEBACK_SECRET.
2. Backend route (POST /orders/:id/cancel): Mark order cancelled in DB, call POST $DUEBACK_URL/api/v1/refunds + POST $DUEBACK_URL/api/v1/sessions with Bearer $DUEBACK_SECRET, and save the token.
3. UI: Mount <iframe src="$DUEBACK_URL/embed?token=<token>" /> inside the order status card; Dueback handles 3s polling, seller UTR matching, and customer SMS verification.`,
  },
  fastapi: {
    label: 'FastAPI + Postgres',
    prompt: `Integrate Dueback into my FastAPI + Postgres service and frontend:
1. Env (.env): Set DUEBACK_URL and DUEBACK_SECRET.
2. Endpoint (POST /orders/{order_id}/cancel): Commit cancellation in Postgres, then use httpx to call POST /api/v1/refunds and POST /api/v1/sessions with Bearer $DUEBACK_SECRET and return { "token": ... }.
3. UI: Embed <iframe src="$DUEBACK_URL/embed?token={token}" /> on the customer order page.`,
  },
};

export function LandingStory() {
  const { cases, addCustomerEvidence, sendEscalation, resetDemoData } = useDueback();
  const flagship = cases.find((c) => c.id === 'RF-2026-4999') ?? cases[0];

  const [selectedBreak, setSelectedBreak] = useState<BreakType>('paid_not_credited');
  const [inspectorCaseId, setInspectorCaseId] = useState<string>('RF-2026-4999');
  const [sampleInput, setSampleInput] = useState('');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [heroPrompt, setHeroPrompt] = useState('');
  const [heroPromptMsg, setHeroPromptMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [heroTab, setHeroTab] = useState<'prompt' | 'cli' | 'sms'>('prompt');
  const [stackPreset, setStackPreset] = useState<StackPreset>('nextjs');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedCli, setCopiedCli] = useState(false);
  const [activeNav, setActiveNav] = useState('hero');
  const [showScrollCue, setShowScrollCue] = useState(true);

  const heroTitleRef = useRef<HTMLHeadingElement>(null);
  const heroSubRef = useRef<HTMLDivElement>(null);
  const heroFolioRef = useRef<HTMLDivElement>(null);

  const activeInspectorCase = cases.find((c) => c.id === inspectorCaseId) ?? flagship;

  // Hero entrance after intro gate reveals
  useEffect(() => {
    const cancel = afterIntro(() => {
      if (prefersReducedMotion()) return;
      const targets = [heroTitleRef.current, heroSubRef.current, heroFolioRef.current].filter(Boolean);
      gsap.fromTo(
        targets,
        { opacity: 0, y: 24, filter: 'blur(6px)' },
        {
          opacity: 1,
          y: 0,
          filter: 'blur(0px)',
          duration: 1.0,
          ease: 'expo.out',
          stagger: 0.1,
          clearProps: 'filter',
        }
      );
    }, 'intro:reveal');
    return cancel;
  }, []);

  // Scroll cue visibility & active chapter tracking
  useEffect(() => {
    const onScroll = () => {
      setShowScrollCue(window.scrollY < window.innerHeight * 0.25);
      const mid = window.scrollY + window.innerHeight * 0.4;
      for (let i = CHAPTER_NAV.length - 1; i >= 0; i--) {
        const el = document.getElementById(CHAPTER_NAV[i].id);
        if (el && el.offsetTop <= mid) {
          setActiveNav(CHAPTER_NAV[i].id);
          break;
        }
      }
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Subtle pointer tilt on hero protagonist dossier (desktop only)
  useEffect(() => {
    const card = heroFolioRef.current;
    if (!card || prefersReducedMotion() || window.innerWidth < 992) return;
    const onMove = (e: PointerEvent) => {
      const rect = card.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width - 0.5;
      const ny = (e.clientY - rect.top) / rect.height - 0.5;
      gsap.to(card, {
        rotateY: nx * 3.2,
        rotateX: -ny * 2.6,
        duration: 0.6,
        ease: 'power2.out',
        transformPerspective: 1200,
      });
    };
    const onLeave = () => {
      gsap.to(card, { rotateY: 0, rotateX: 0, duration: 0.8, ease: 'power3.out' });
    };
    card.addEventListener('pointermove', onMove);
    card.addEventListener('pointerleave', onLeave);
    return () => {
      card.removeEventListener('pointermove', onMove);
      card.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  // Scrubbed timeline for Beat 2: Five Blind Parties aligning under the hairline rule
  const buildBlindChapter: Build = useCallback(({ tl, q }) => {
    const cards = q('.blind-card');
    const ruleLine = q('.align-rule');
    const gapTag = q('.gap-callout');
    const heading = q('.blind-heading');

    tl.fromTo(
      heading,
      { opacity: 0.25, y: 24 },
      { opacity: 1, y: 0, duration: 0.2, ease: 'power2.out', immediateRender: false },
      0.04
    );

    cards.forEach((card, idx) => {
      const offsetY = idx % 2 === 0 ? -36 - idx * 8 : 34 + idx * 6;
      tl.fromTo(
        card,
        { y: offsetY, opacity: 0.35 },
        { y: 0, opacity: 1, duration: 0.38, ease: 'power2.inOut', immediateRender: false },
        0.16 + idx * 0.05
      );
    });

    tl.fromTo(
      ruleLine,
      { scaleX: 0, transformOrigin: 'left center' },
      { scaleX: 1, duration: 0.35, ease: 'power2.inOut', immediateRender: false },
      0.34
    );

    tl.fromTo(
      gapTag,
      { opacity: 0, y: 14 },
      { opacity: 1, y: 0, duration: 0.22, ease: 'power3.out', immediateRender: false },
      0.6
    );
  }, []);

  const handleBreakSelect = (b: BreakType) => {
    setSelectedBreak(b);
    const matching = cases.find((c) => c.ruleMatch.breakType === b);
    if (matching) {
      setInspectorCaseId(matching.id);
    }
  };

  const handleEvidenceSubmit = (textToRun?: string) => {
    const payload = (textToRun ?? sampleInput).trim();
    const res = addCustomerEvidence(activeInspectorCase.id, payload, 'Interactive Proof Check');
    setFeedback({ ok: res.ok, text: res.message });
    if (res.ok && !textToRun) setSampleInput('');
  };

  const handleHeroPromptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = heroPrompt.trim();
    if (!trimmed) {
      setHeroPromptMsg({
        ok: false,
        text: 'Paste a bank SMS, UTR, or click a sample below to test against #RF-2026-4999.',
      });
      return;
    }
    const res = addCustomerEvidence(flagship.id, trimmed, 'Hero Prompt Check');
    setHeroPromptMsg({ ok: res.ok, text: res.message });
    if (res.ok) setHeroPrompt('');
  };

  const handleCopyCli = async () => {
    try {
      await navigator.clipboard.writeText(CLI_COMMAND);
      setCopiedCli(true);
      setTimeout(() => setCopiedCli(false), 1800);
    } catch {
      setCopiedCli(true);
      setTimeout(() => setCopiedCli(false), 1800);
    }
  };

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(INTEGRATION_PROMPTS[stackPreset].prompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1800);
    }
  };

  return (
    <div className="relative min-h-screen">
      <NavBar />

      {/* Quiet desktop position chrome rail */}
      <aside
        aria-label="Chapter progress"
        className="position-rail hidden 2xl:flex fixed right-5 top-1/2 -translate-y-1/2 z-40 flex-col gap-3"
      >
        {CHAPTER_NAV.map((item) => {
          const isCurrent = activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => scrollToTarget(`#${item.id}`)}
              className="group flex items-center justify-end gap-2.5 text-right cursor-pointer"
              aria-label={`Jump to ${item.label}`}
            >
              <span
                className={`font-mono text-[10px] tracking-[0.16em] uppercase transition-all duration-300 ${
                  isCurrent
                    ? 'opacity-100 text-[var(--accent)] font-medium'
                    : 'opacity-0 group-hover:opacity-75 text-[var(--ink-2)]'
                }`}
              >
                {item.code} · {item.label}
              </span>
              <span
                className={`block rounded-full transition-all duration-300 ${
                  isCurrent
                    ? 'w-2.5 h-2.5 bg-[var(--accent)]'
                    : 'w-1.5 h-1.5 bg-[var(--ink-3)] group-hover:bg-[var(--ink)]'
                }`}
              />
            </button>
          );
        })}
      </aside>

      {/* ─────────────────────────────────────────────────────────────────────────
          BEAT 1 · HOOK: SUNLIT CLEARINGHOUSE DESK & LIVE CASE DOSSIER
      ───────────────────────────────────────────────────────────────────────── */}
      <section
        id="hero"
        data-bg="paper"
        className="relative min-h-[100svh] pt-28 pb-16 px-6 sm:px-10 flex flex-col justify-between overflow-x-clip"
      >
        <div className="max-w-7xl mx-auto w-full grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center my-auto">
          {/* Left: Editorial Statement & Primary Actions */}
          <div className="lg:col-span-6 space-y-5">
            <h1
              ref={heroTitleRef}
              className="font-serif text-[clamp(44px,5.6vw,84px)] leading-[0.94] tracking-[-0.03em] text-[var(--ink)]"
            >
              Your refund was issued.{' '}
              <span className="italic block text-[var(--accent)] mt-1">
                Nowhere to be found.
              </span>
            </h1>

            <div ref={heroSubRef} className="space-y-5">
              <p className="text-[16px] sm:text-[17px] leading-[1.56] text-[var(--ink-2)] max-w-[50ch]">
                When a refund stalls between five ledgers, each party checks only its own books.
                Dueback assembles one verified case file, pins the exact break, and escalates with
                a deadline.
              </p>

              {/* Hero Front-Door Integration Box: AI Prompt + CLI Command + Live SMS Check */}
              <div className="rounded-[20px] bg-[var(--surface)] border border-[var(--line-strong)] shadow-[var(--shadow-paper)] overflow-hidden">
                {/* Tab Switcher Header */}
                <div className="px-4 py-2.5 bg-[var(--surface-2)] border-b border-[var(--line)] flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1 rounded-lg p-0.5 bg-[rgba(24,26,29,0.05)]">
                    {(
                      [
                        ['prompt', 'AI Integration Prompt'],
                        ['cli', 'CLI Command'],
                        ['sms', 'Test SMS / UTR'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setHeroTab(key)}
                        className={`px-2.5 py-1 rounded-md font-mono text-[11px] transition-colors cursor-pointer ${
                          heroTab === key
                            ? 'bg-[var(--surface)] text-[var(--ink)] font-medium shadow-xs'
                            : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <Link
                    href="/architecture"
                    data-label="System Architecture"
                    className="font-mono text-[10.5px] text-[var(--accent-ink)] editorial-link"
                  >
                    Architecture
                  </Link>
                </div>

                {heroTab === 'prompt' && (
                  <div className="p-4 sm:p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
                        Paste into Cursor, Claude Code, or Antigravity
                      </span>
                      <div className="flex items-center gap-1">
                        {(Object.keys(INTEGRATION_PROMPTS) as StackPreset[]).map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => setStackPreset(s)}
                            className={`px-2 py-0.5 rounded-md font-mono text-[10px] border cursor-pointer transition-colors ${
                              stackPreset === s
                                ? 'bg-[var(--ink)] text-[var(--page)] border-[var(--ink)]'
                                : 'bg-[var(--surface-2)] text-[var(--ink-2)] border-[var(--line)] hover:text-[var(--ink)]'
                            }`}
                          >
                            {INTEGRATION_PROMPTS[s].label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <pre className="whitespace-pre-wrap font-mono text-[11px] leading-[1.5] text-[var(--ink)] bg-[var(--surface-2)] rounded-xl p-3 border border-[var(--line)] max-h-28 overflow-y-auto archival-scroll">
                      {INTEGRATION_PROMPTS[stackPreset].prompt}
                    </pre>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <span className="font-mono text-[10.5px] text-[var(--ink-3)]">
                        Wires .env, backend API, DB state &amp; /embed UI
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyPrompt}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-[10px] bg-[var(--accent)] text-[var(--surface)] text-xs font-medium hover:bg-[var(--accent-hover)] transition-colors cursor-pointer"
                      >
                        <span>{copiedPrompt ? 'Copied Prompt' : 'Copy Integration Prompt'}</span>
                        <IconArrow size={14} />
                      </button>
                    </div>
                  </div>
                )}

                {heroTab === 'cli' && (
                  <div className="p-4 sm:p-5 space-y-3">
                    <p className="text-xs text-[var(--ink-2)] leading-relaxed">
                      Run inside any Next.js App Router store to scaffold{' '}
                      <code className="font-mono text-[var(--ink)]">.env.local</code>,{' '}
                      <code className="font-mono text-[var(--ink)]">api/dueback/cancel/route.ts</code>,
                      and <code className="font-mono text-[var(--ink)]">components/DuebackStatus.tsx</code>.
                    </p>
                    <div className="flex items-center justify-between gap-3 rounded-xl px-3.5 py-3 bg-[var(--surface-2)] border border-[var(--line)]">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-xs text-[var(--accent)] font-medium">$</span>
                        <code className="font-mono text-xs text-[var(--ink)] truncate">
                          {CLI_COMMAND}
                        </code>
                      </div>
                      <button
                        type="button"
                        onClick={handleCopyCli}
                        className="px-3 py-1.5 rounded-lg bg-[var(--ink)] text-[var(--page)] font-mono text-[11px] hover:bg-[var(--accent)] transition-colors cursor-pointer shrink-0"
                      >
                        {copiedCli ? 'Copied' : 'Copy CLI'}
                      </button>
                    </div>
                  </div>
                )}

                {heroTab === 'sms' && (
                  <form onSubmit={handleHeroPromptSubmit} className="p-4 sm:p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
                        Test deterministic matcher on #{flagship.id}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setHeroPrompt('04 Dec DR Rs 4,999 BAZAARNORTH · No credit posted')
                          }
                          className="px-2 py-0.5 rounded-md bg-[var(--surface-2)] border border-[var(--line)] font-mono text-[10px] text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
                        >
                          Debit only
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setHeroPrompt('Credited Rs 4,999 via UTR 634590128841 BAZAARNORTH')
                          }
                          className="px-2 py-0.5 rounded-md bg-[var(--surface-2)] border border-[var(--line)] font-mono text-[10px] text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
                        >
                          Credit UTR
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <input
                        type="text"
                        value={heroPrompt}
                        onChange={(e) => setHeroPrompt(e.target.value)}
                        placeholder="e.g. Credited Rs 4,999 via UTR 634590128841"
                        aria-label="Paste bank SMS or UTR to verify"
                        className="flex-1 h-11 px-3.5 rounded-xl glass-inset font-mono text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)]"
                      />
                      <button
                        type="submit"
                        className="inline-flex items-center justify-center gap-2 px-4 h-11 rounded-[10px] bg-[var(--accent)] text-[var(--surface)] text-xs font-medium hover:bg-[var(--accent-hover)] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <span>Run Check</span>
                        <IconArrow size={15} />
                      </button>
                    </div>

                    {heroPromptMsg && (
                      <p
                        role="status"
                        className="font-mono text-[11px]"
                        style={{ color: heroPromptMsg.ok ? 'var(--sage)' : 'var(--accent-ink)' }}
                      >
                        {heroPromptMsg.text}
                      </p>
                    )}
                  </form>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Link
                  href="/customer"
                  data-label="Customer Live Status"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[10px] bg-[var(--ink)] text-[var(--page)] text-xs font-medium hover:bg-[var(--accent)] transition-colors"
                >
                  <span>Customer Status View</span>
                  <IconArrowUpRight size={14} />
                </Link>
                <Link
                  href="/seller"
                  data-label="Seller Refund Desk"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[10px] glass-strong text-[var(--ink)] text-xs font-medium hover:border-[var(--line-strong)] transition-colors"
                >
                  <span>Seller Desk</span>
                  <IconArrowUpRight size={14} />
                </Link>
                <span className="font-mono text-[11px] text-[var(--ink-3)] ml-auto hidden sm:inline">
                  NO MONEY MOVEMENT · DETERMINISTIC
                </span>
              </div>
            </div>
          </div>

          {/* Right: Protagonist — The Live Case Dossier Folio */}
          <div className="lg:col-span-6">
            <div
              ref={heroFolioRef}
              className="relative rounded-[24px] bg-[var(--surface)] border border-[var(--line-strong)] shadow-[var(--shadow-lift)] overflow-hidden"
            >
              {/* Top Dossier Header Strip */}
              <div className="px-6 py-4 bg-[var(--surface-2)] border-b border-[var(--line)] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <IconDossier size={18} active className="text-[var(--accent)]" />
                  <span className="font-mono text-xs font-medium tracking-[0.06em] text-[var(--ink)]">
                    CASE #{flagship.id}
                  </span>
                </div>
                <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--accent-ink)] bg-[var(--accent-soft)] px-2.5 py-1 rounded-md border border-[var(--accent-border)]">
                  {STATUS_LABELS[flagship.status]}
                </span>
              </div>

              {/* Order Summary & Amount */}
              <div className="p-6 sm:p-7 space-y-6">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-[var(--ink-3)]">
                      {flagship.orderId} · {flagship.parties[0].name}
                    </p>
                    <h2 className="font-serif text-2xl sm:text-3xl text-[var(--ink)] mt-1">
                      {flagship.itemName}
                    </h2>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-2xl sm:text-3xl font-medium text-[var(--ink)] tabular-nums">
                      {formatInr(flagship.amountInr)}
                    </p>
                    <p className="font-mono text-[11px] text-[var(--ink-3)] mt-0.5">
                      T+{flagship.daysElapsed} days elapsed
                    </p>
                  </div>
                </div>

                {/* 3 Separated States Strip */}
                <div className="grid grid-cols-3 gap-2.5">
                  {[
                    {
                      label: '1. Initiated',
                      done: flagship.threeStates.initiated.done,
                      meta: flagship.threeStates.initiated.timestamp ?? 'Pending',
                    },
                    {
                      label: '2. Processed',
                      done: flagship.threeStates.processed.done,
                      meta: flagship.threeStates.processed.timestamp ?? 'Pending',
                    },
                    {
                      label: '3. Credited',
                      done: flagship.threeStates.credited.done,
                      meta: flagship.threeStates.credited.done ? 'Confirmed' : 'Absent at bank',
                    },
                  ].map((st) => (
                    <div
                      key={st.label}
                      className={`rounded-xl p-3 border ${
                        st.done
                          ? 'bg-[var(--sage-soft)] border-[rgba(42,107,79,0.22)]'
                          : 'bg-[var(--accent-soft)] border-[var(--accent-border)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-[11px] font-medium text-[var(--ink)]">
                          {st.label}
                        </span>
                        {st.done ? (
                          <IconVerifiedSeal size={15} className="text-[var(--sage)]" />
                        ) : (
                          <IconBreak size={15} className="text-[var(--accent)]" />
                        )}
                      </div>
                      <p className="font-mono text-[10px] text-[var(--ink-2)] mt-1.5 truncate">
                        {st.meta}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Perforated rule */}
                <div className="h-3 -mx-7 perforation opacity-85" aria-hidden="true" />

                {/* Detected Break & Holding Party */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--accent-ink)]">
                      {BREAK_META[flagship.ruleMatch.breakType].label}
                    </span>
                    <span className="font-mono text-[11px] text-[var(--ink-3)]">
                      {flagship.ruleMatch.ruleId} ({flagship.ruleMatch.version})
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed text-[var(--ink-2)]">
                    {flagship.ruleMatch.contradictionSummary}
                  </p>
                </div>

                {/* Bottom Action Bar inside Dossier */}
                <div className="pt-2 border-t border-[var(--line)] flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs text-[var(--ink-2)]">
                    <IconDeadline size={16} className="text-[var(--amber)]" />
                    <span>
                      Holding party:{' '}
                      <strong className="font-medium text-[var(--ink)]">
                        {PARTY_META[flagship.ruleMatch.holdingParty].label}
                      </strong>
                    </span>
                  </div>
                  <Link
                    href="/console"
                    data-label="Agent & Operations Console"
                    className="editorial-link font-mono text-xs text-[var(--accent-ink)] font-medium"
                  >
                    <span>Open escalation draft</span>
                    <IconArrowUpRight size={14} />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* True Corner Captions + First-Screen Scroll Cue */}
        <div className="max-w-7xl mx-auto w-full pt-8 flex items-center justify-between gap-4 text-[11px] font-mono text-[var(--ink-3)]">
          <span>SINGLE SOURCE OF TRUTH · 5-PARTY LEDGER</span>
          <button
            type="button"
            onClick={() => scrollToTarget('#real-evidence')}
            className={`scroll-cue hidden sm:inline-flex items-center gap-2 text-[var(--ink-2)] hover:text-[var(--ink)] transition-opacity duration-500 cursor-pointer ${
              showScrollCue ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            <span>Scroll to see real cases</span>
            <IconArrow size={14} className="rotate-90" />
          </button>
          <span>GATEWAY &amp; BANK RAILS SIMULATED</span>
        </div>
      </section>

      {/* ─────────────────────────────────────────────────────────────────────────
          REAL PROBLEM EVIDENCE: ACTUAL MARKETPLACE SCREENSHOTS
      ───────────────────────────────────────────────────────────────────────── */}
      <section
        id="real-evidence"
        data-bg="paper"
        className="py-24 sm:py-28 px-6 sm:px-10 border-t border-[var(--line)] bg-[rgba(250,247,240,0.55)]"
      >
        <div className="max-w-7xl mx-auto space-y-12">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6" data-reveal>
            <div className="space-y-2.5 max-w-2xl">
              <h2 className="font-serif text-4xl sm:text-5xl leading-[1.03] tracking-[-0.025em] text-[var(--ink)]">
                What shoppers actually see.{' '}
                <span className="italic text-[var(--accent)]">Vague status, zero proof.</span>
              </h2>
              <p className="text-base text-[var(--ink-2)] leading-relaxed">
                Real screenshots from Indian e-commerce orders: indefinite progress labels,
                in-transit blame shifting, and delays with no statutory clock.
              </p>
            </div>
            <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
              Real Marketplace Captures · 3 Failure Modes
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6" data-reveal>
            {REAL_SCREENSHOTS.map((shot) => (
              <article
                key={shot.id}
                className="rounded-[22px] bg-[var(--surface)] border border-[var(--line-strong)] shadow-[var(--shadow-paper)] overflow-hidden flex flex-col justify-between"
              >
                <div className="p-4 bg-[var(--surface-2)] border-b border-[var(--line)]">
                  <div className="flex items-center justify-between mb-3">
                    <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-[var(--accent-ink)]">
                      {shot.id} · {shot.tag}
                    </span>
                    <span className="font-mono text-[10px] text-[var(--ink-3)]">
                      Original App UI
                    </span>
                  </div>
                  <div className="rounded-xl overflow-hidden border border-[var(--line)] bg-white aspect-[16/10] flex items-center justify-center">
                    <img
                      src={shot.src}
                      alt={shot.alt}
                      className="w-full h-full object-contain"
                      loading="lazy"
                    />
                  </div>
                </div>

                <div className="p-5 space-y-3 flex-1 flex flex-col justify-between">
                  <div>
                    <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
                      What the shopper gets
                    </span>
                    <p className="text-sm text-[var(--ink-2)] mt-1 leading-relaxed">
                      {shot.seenInApp}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-[var(--line)]">
                    <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--sage)]">
                      Dueback Resolution
                    </span>
                    <p className="text-sm font-medium text-[var(--ink)] mt-1 leading-relaxed">
                      {shot.duebackFix}
                    </p>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* ─────────────────────────────────────────────────────────────────────────
          BEAT 2 · TENSION: THE FIVE BLIND PARTIES (DESKTOP SCRUBBED CHAPTER)
      ───────────────────────────────────────────────────────────────────────── */}
      <div className="hidden md:block">
        <Chapter
          id="blind-chain"
          vh={230}
          tone="dark"
          className="ledger-desk-dark text-[var(--ink-on-dark)]"
          build={buildBlindChapter}
          back={
            <div className="h-full w-full flex flex-col justify-between pt-24 pb-10 px-10 max-w-7xl mx-auto">
              <div className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--ink-on-dark-3)]">
                02 · The Five-Party Blind Spot
              </div>
              <div className="font-serif text-[14vw] leading-none tracking-[-0.04em] text-[rgba(245,241,232,0.03)] select-none pointer-events-none">
                FIVE RAILS
              </div>
              <div className="font-mono text-[11px] text-[var(--ink-on-dark-3)]">
                Each party gives a factually true answer that leaves the shopper nowhere.
              </div>
            </div>
          }
          front={
            <div className="h-full w-full max-w-7xl mx-auto px-8 flex flex-col justify-center gap-10">
              <div className="blind-heading max-w-2xl space-y-3">
                <h2 className="font-serif text-4xl lg:text-6xl leading-[1.02] tracking-[-0.025em]">
                  Five parties hold fragments.{' '}
                  <span className="italic text-[var(--ink-on-dark-2)]">
                    None holds the trail.
                  </span>
                </h2>
                <p className="text-base text-[var(--ink-on-dark-2)] max-w-[54ch]">
                  Every entity along the refund chain can truthfully point elsewhere. The customer
                  becomes the integration layer—hunting UTRs, screenshots, and bank entries by hand.
                </p>
              </div>

              {/* Alignment track & 5 party cards */}
              <div className="relative pt-4">
                <div
                  className="align-rule absolute top-[52%] inset-x-0 h-px bg-[var(--accent)] opacity-75"
                  aria-hidden="true"
                />
                <div className="relative grid grid-cols-5 gap-4">
                  {[
                    {
                      step: '01',
                      party: 'Marketplace',
                      truth: '"Order cancelled. Handed off at platform boundary."',
                      blind: 'Cannot see bank credit.',
                    },
                    {
                      step: '02',
                      party: 'Seller',
                      truth: '"Marked refund processed on merchant portal."',
                      blind: 'Assumes gateway settled.',
                    },
                    {
                      step: '03',
                      party: 'Payment Gateway',
                      truth: '"Batch file PBG-9921 dispatched on our rails."',
                      blind: 'Sees only its own rail.',
                    },
                    {
                      step: '04',
                      party: 'Acquiring Bank',
                      truth: '"Batch acknowledged; UTR awaiting release."',
                      blind: 'No customer order context.',
                      isBreak: true,
                    },
                    {
                      step: '05',
                      party: 'Issuing Bank',
                      truth: '"Zero inward credit of Rs 4,999 posted."',
                      blind: 'Knows nothing of order.',
                    },
                  ].map((item) => (
                    <div
                      key={item.step}
                      className={`blind-card rounded-2xl p-5 border flex flex-col justify-between min-h-[210px] ${
                        item.isBreak
                          ? 'bg-[#2A2020] border-[var(--accent)]'
                          : 'bg-[var(--surface-dark-2)] border-[var(--line-on-dark)]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[11px] text-[var(--ink-on-dark-3)]">
                          {item.step}
                        </span>
                        {item.isBreak && (
                          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#E69385]">
                            Break Point
                          </span>
                        )}
                      </div>
                      <div className="space-y-2 my-3">
                        <h3 className="font-serif text-2xl text-[var(--ink-on-dark)]">
                          {item.party}
                        </h3>
                        <p className="text-xs leading-relaxed text-[var(--ink-on-dark-2)]">
                          {item.truth}
                        </p>
                      </div>
                      <p className="font-mono text-[10px] text-[var(--ink-on-dark-3)] pt-2 border-t border-[var(--line-on-dark)]">
                        {item.blind}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="gap-callout flex items-center justify-between rounded-xl px-5 py-3.5 border border-[var(--accent-border)] bg-[rgba(184,59,40,0.12)] max-w-3xl">
                <div className="flex items-center gap-3 text-sm text-[var(--ink-on-dark)]">
                  <IconBreak size={18} className="text-[#E69385] shrink-0" />
                  <span>
                    Dueback aligns all five ledgers on one timeline so the gap between Acquiring
                    Bank and Issuing Bank cannot hide behind partial truths.
                  </span>
                </div>
              </div>
            </div>
          }
        />
      </div>

      {/* Mobile version of Beat 2 (clean vertical stack, zero squashing) */}
      <section
        id="blind-chain-mobile"
        className="md:hidden ledger-desk-dark text-[var(--ink-on-dark)] py-20 px-6 space-y-8"
      >
        <div className="space-y-3">
          <h2 className="font-serif text-4xl leading-[1.04]">
            Five parties hold fragments.{' '}
            <span className="italic text-[var(--ink-on-dark-2)]">None holds the trail.</span>
          </h2>
          <p className="text-sm text-[var(--ink-on-dark-2)] leading-relaxed">
            Every party gives a factually true answer that leaves the shopper reconciling screenshots
            and UTRs by hand.
          </p>
        </div>

        <div className="space-y-3">
          {[
            { step: '01', party: 'Marketplace', truth: 'Cancelled order; stops at platform boundary.' },
            { step: '02', party: 'Seller', truth: 'Marked refund processed; cannot see bank credit.' },
            { step: '03', party: 'Payment Gateway', truth: 'Dispatched batch on its own rail only.' },
            {
              step: '04',
              party: 'Acquiring Bank',
              truth: 'Holds settlement awaiting valid NPCI UTR release.',
              isBreak: true,
            },
            { step: '05', party: 'Issuing Bank', truth: 'Zero inward credit posted; no order context.' },
          ].map((item) => (
            <div
              key={item.step}
              className={`rounded-xl p-4 border ${
                item.isBreak
                  ? 'bg-[#2A2020] border-[var(--accent)]'
                  : 'bg-[var(--surface-dark-2)] border-[var(--line-on-dark)]'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="font-serif text-xl">{item.party}</span>
                <span className="font-mono text-[11px] text-[var(--ink-on-dark-3)]">
                  {item.isBreak ? 'BREAK POINT' : item.step}
                </span>
              </div>
              <p className="text-xs text-[var(--ink-on-dark-2)]">{item.truth}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ─────────────────────────────────────────────────────────────────────────
          BEAT 3 · THE TURN: THREE STATES NEVER MERGED & THE FOUR BREAKS
      ───────────────────────────────────────────────────────────────────────── */}
      <section id="three-states" data-bg="paper" className="py-24 sm:py-32 px-6 sm:px-10">
        <div className="max-w-7xl mx-auto space-y-16">
          <div className="max-w-4xl space-y-6" data-reveal>
            <FillText
              as="h2"
              className="font-serif text-4xl sm:text-5xl lg:text-6xl leading-[1.04] tracking-[-0.025em] text-[var(--ink)]"
            >
              Initiated, processed, and credited are three separate states. Dueback never merges
              them.
            </FillText>
            <p className="text-base sm:text-lg text-[var(--ink-2)] max-w-[58ch] leading-relaxed">
              Most support desks mark a refund finished as soon as the seller clicks processed. By
              enforcing three separate states, our rules engine pinpoints which of the four breaks
              stopped the money.
            </p>
          </div>

          {/* Interactive 4 Breaks Selector + 3-State Separation Proof */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start" data-reveal>
            <div className="lg:col-span-5 space-y-3">
              {(Object.keys(BREAK_META) as BreakType[]).map((key, idx) => {
                const meta = BREAK_META[key];
                const active = selectedBreak === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleBreakSelect(key)}
                    className={`w-full text-left rounded-2xl p-5 border transition-all duration-300 cursor-pointer ${
                      active
                        ? 'bg-[var(--surface)] border-[var(--ink)] shadow-[var(--shadow-paper)]'
                        : 'bg-transparent border-[var(--line)] hover:border-[var(--line-strong)] hover:bg-[rgba(250,247,240,0.5)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-[var(--accent-ink)] font-medium">
                        0{idx + 1} · {meta.ruleId}
                      </span>
                      <span
                        className={`w-2 h-2 rounded-full transition-colors ${
                          active ? 'bg-[var(--accent)]' : 'bg-[var(--line-strong)]'
                        }`}
                      />
                    </div>
                    <h3 className="font-serif text-2xl text-[var(--ink)] mt-1.5">
                      {meta.shortTitle}
                    </h3>
                    <p className="text-sm text-[var(--ink-2)] mt-1 leading-relaxed">
                      {meta.summary}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="lg:col-span-7 rounded-[24px] bg-[var(--surface)] border border-[var(--line-strong)] p-6 sm:p-8 shadow-[var(--shadow-paper)] space-y-7">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-[var(--line)]">
                <div>
                  <span className="font-mono text-xs text-[var(--accent-ink)]">
                    {BREAK_META[selectedBreak].label}
                  </span>
                  <h3 className="font-serif text-3xl text-[var(--ink)] mt-1">
                    {activeInspectorCase.id} · {formatInr(activeInspectorCase.amountInr)}
                  </h3>
                </div>
                <span className="font-mono text-xs px-3 py-1.5 rounded-lg bg-[var(--surface-2)] text-[var(--ink)]">
                  Holding Party: {PARTY_META[activeInspectorCase.ruleMatch.holdingParty].label}
                </span>
              </div>

              {/* Live 3-State Separation Diagram */}
              <div className="space-y-4">
                {[
                  {
                    step: 'State 01 · Initiated',
                    state: activeInspectorCase.threeStates.initiated,
                  },
                  {
                    step: 'State 02 · Processed',
                    state: activeInspectorCase.threeStates.processed,
                  },
                  {
                    step: 'State 03 · Credited',
                    state: activeInspectorCase.threeStates.credited,
                  },
                ].map((row) => (
                  <div
                    key={row.step}
                    className={`rounded-xl p-4 border flex items-start justify-between gap-4 ${
                      row.state.done
                        ? 'bg-[var(--sage-soft)] border-[rgba(42,107,79,0.2)]'
                        : 'bg-[var(--accent-soft)] border-[var(--accent-border)]'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        {row.state.done ? (
                          <IconVerifiedSeal size={16} className="text-[var(--sage)]" />
                        ) : (
                          <IconBreak size={16} className="text-[var(--accent)]" />
                        )}
                        <span className="font-mono text-xs font-medium text-[var(--ink)]">
                          {row.step}
                        </span>
                      </div>
                      <p className="text-sm text-[var(--ink-2)]">{row.state.note}</p>
                    </div>
                    <span className="font-mono text-[11px] text-[var(--ink-3)] shrink-0">
                      {row.state.timestamp ?? 'Unconfirmed'}
                    </span>
                  </div>
                ))}
              </div>

              <div className="rounded-xl p-4 bg-[var(--surface-2)] border border-[var(--line)] space-y-1.5">
                <div className="flex items-center justify-between text-xs font-mono text-[var(--ink-2)]">
                  <span>
                    Rule Fired: {activeInspectorCase.ruleMatch.ruleId} (
                    {activeInspectorCase.ruleMatch.version})
                  </span>
                  <span>Effective {activeInspectorCase.ruleMatch.effectiveDate}</span>
                </div>
                <p className="text-sm text-[var(--ink)]">
                  {activeInspectorCase.ruleMatch.contradictionSummary}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─────────────────────────────────────────────────────────────────────────
          BEAT 4 · PROOF BY DOING: INTERACTIVE RS 4,999 CASE FILE WORKBENCH
      ───────────────────────────────────────────────────────────────────────── */}
      <section
        id="live-proof"
        data-bg="paper"
        className="py-24 sm:py-32 px-6 sm:px-10 border-t border-[var(--line)] bg-[rgba(250,247,240,0.55)]"
      >
        <div className="max-w-7xl mx-auto space-y-12">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6" data-reveal>
            <div className="space-y-3 max-w-2xl">
              <h2 className="font-serif text-4xl sm:text-5xl leading-[1.04] tracking-[-0.025em] text-[var(--ink)]">
                Test the live case file.{' '}
                <span className="italic text-[var(--ink-2)]">Not a screenshot.</span>
              </h2>
              <p className="text-base text-[var(--ink-2)] leading-relaxed">
                Inspect the flagship Rs 4,999 demo case, paste a bank SMS or UTR to run the
                deterministic evidence extractor, or dispatch the escalation right here. Changes
                persist across Customer Status and Agent Console.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  resetDemoData();
                  setFeedback({ ok: true, text: 'Demo cases restored to initial state.' });
                }}
                className="px-3.5 py-2 rounded-lg text-xs font-mono border border-[var(--line-strong)] text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
              >
                Reset Demo State
              </button>
              <Link
                href="/customer"
                data-label="Customer Live Status"
                className="px-4 py-2 rounded-lg text-xs font-mono bg-[var(--ink)] text-[var(--page)] hover:bg-[var(--accent)] transition-colors"
              >
                Full Customer View →
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8" data-reveal>
            {/* Left: Evidence Tester + One-Action Escalation */}
            <div className="lg:col-span-6 rounded-[24px] bg-[var(--surface)] border border-[var(--line-strong)] p-6 sm:p-8 shadow-[var(--shadow-paper)] space-y-6">
              <div className="flex items-center justify-between gap-3 pb-4 border-b border-[var(--line)]">
                <div className="flex items-center gap-2.5">
                  <IconUploadReceipt size={18} active className="text-[var(--accent)]" />
                  <h3 className="font-serif text-2xl text-[var(--ink)]">
                    Evidence Extractor &amp; Reference Matcher
                  </h3>
                </div>
                <span className="font-mono text-[11px] text-[var(--ink-3)]">
                  Case #{activeInspectorCase.id}
                </span>
              </div>

              <div className="space-y-3">
                <label
                  htmlFor="landing-evidence-input"
                  className="block text-xs font-mono uppercase tracking-[0.14em] text-[var(--ink-2)]"
                >
                  Paste bank SMS, statement line, or UTR
                </label>
                <textarea
                  id="landing-evidence-input"
                  rows={3}
                  value={sampleInput}
                  onChange={(e) => setSampleInput(e.target.value)}
                  placeholder="Example: 11 Dec CR Rs 4,999.00 via UTR 634590128841 BAZAARNORTH REFUND"
                  className="w-full rounded-xl glass-inset px-4 py-3 text-sm font-mono text-[var(--ink)] placeholder:text-[var(--ink-3)] resize-none"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleEvidenceSubmit(
                        '04 Dec DR Rs 4,999.00 BAZAARNORTH · No credit posted through 11 Dec'
                      )
                    }
                    className="px-3 py-1.5 rounded-lg text-xs font-mono bg-[var(--surface-2)] text-[var(--ink-2)] hover:text-[var(--ink)] border border-[var(--line)] cursor-pointer"
                  >
                    Try: No-credit statement
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleEvidenceSubmit(
                        `11 Dec CR ${formatInr(activeInspectorCase.amountInr)} via UTR 634590128841 BAZAARNORTH REFUND`
                      )
                    }
                    className="px-3 py-1.5 rounded-lg text-xs font-mono bg-[var(--surface-2)] text-[var(--ink-2)] hover:text-[var(--ink)] border border-[var(--line)] cursor-pointer"
                  >
                    Try: Valid credit UTR (closes case)
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => handleEvidenceSubmit()}
                  className="px-4 py-2.5 rounded-[10px] bg-[var(--ink)] text-[var(--page)] text-sm font-medium hover:bg-[var(--accent)] transition-colors cursor-pointer"
                >
                  Run Extraction &amp; Match
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sendEscalation(activeInspectorCase.id);
                    setFeedback({
                      ok: true,
                      text: `Escalation dispatched to ${activeInspectorCase.escalation.recipientDesk}.`,
                    });
                  }}
                  disabled={activeInspectorCase.status === 'resolved'}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[10px] border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-ink)] text-sm font-medium hover:bg-[var(--accent)] hover:text-[var(--surface)] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <IconStamp size={16} />
                  <span>
                    {activeInspectorCase.escalation.sentAt
                      ? 'Re-send Escalation'
                      : 'Send Escalation (1 Action)'}
                  </span>
                </button>
              </div>

              {feedback && (
                <div
                  role="status"
                  className={`rounded-xl px-4 py-3 text-xs font-mono border ${
                    feedback.ok
                      ? 'bg-[var(--sage-soft)] border-[rgba(42,107,79,0.24)] text-[var(--sage)]'
                      : 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-ink)]'
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              <p className="text-[11px] font-mono text-[var(--ink-3)] pt-2 border-t border-[var(--line)]">
                AI/Parser scope: extracts references &amp; amounts only. Rules engine decides status.
              </p>
            </div>

            {/* Right: Live Drafted Escalation & Append-Only Event Trail */}
            <div className="lg:col-span-6 rounded-[24px] bg-[var(--surface)] border border-[var(--line-strong)] p-6 sm:p-8 shadow-[var(--shadow-paper)] flex flex-col justify-between gap-6">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3 pb-4 border-b border-[var(--line)]">
                  <div>
                    <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
                      Generated Escalation Notice
                    </span>
                    <h3 className="font-serif text-2xl text-[var(--ink)] mt-0.5">
                      {activeInspectorCase.escalation.recipientDesk}
                    </h3>
                  </div>
                  <span className="font-mono text-xs text-[var(--amber)]">
                    {activeInspectorCase.escalation.deadlineLabel}
                  </span>
                </div>

                <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-[var(--ink-2)] bg-[var(--surface-2)] rounded-xl p-4 border border-[var(--line)] max-h-56 overflow-y-auto archival-scroll">
                  {activeInspectorCase.escalation.body}
                </pre>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs font-mono text-[var(--ink-3)]">
                  <span>APPEND-ONLY AUDIT TRAIL ({activeInspectorCase.eventLog.length} EVENTS)</span>
                  <Link
                    href="/console"
                    data-label="Agent & Operations Console"
                    className="editorial-link text-[var(--ink)]"
                  >
                    Inspect in Console
                  </Link>
                </div>
                <div className="space-y-2 max-h-40 overflow-y-auto archival-scroll pr-1">
                  {activeInspectorCase.eventLog
                    .slice()
                    .reverse()
                    .map((ev) => (
                      <div
                        key={ev.id}
                        className="flex items-start justify-between gap-3 text-xs py-2 border-b border-[var(--line)] last:border-0"
                      >
                        <div>
                          <span className="font-medium text-[var(--ink)]">{ev.action}</span>
                          <p className="text-[var(--ink-2)] mt-0.5">{ev.detail}</p>
                        </div>
                        <span className="font-mono text-[10px] text-[var(--ink-3)] shrink-0">
                          {ev.timestamp}
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─────────────────────────────────────────────────────────────────────────
          BEAT 5 · DEPTH: DETERMINISTIC ENGINE & AI BOUNDARY
      ───────────────────────────────────────────────────────────────────────── */}
      <section id="deterministic" data-bg="paper" className="py-24 sm:py-32 px-6 sm:px-10 border-t border-[var(--line)]">
        <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
          <div className="lg:col-span-5 space-y-5" data-reveal>
            <h2 className="font-serif text-4xl sm:text-5xl leading-[1.04] tracking-[-0.025em] text-[var(--ink)]">
              Rules decide the money.{' '}
              <span className="italic text-[var(--ink-2)]">Never a language model.</span>
            </h2>
            <p className="text-base text-[var(--ink-2)] leading-relaxed">
              Every break flag names the versioned rule, source circular, effective date, and raw
              evidence behind it. When a rule is ambiguous, the engine states that it does not know
              instead of inventing a deadline.
            </p>
            <div className="rounded-2xl p-5 bg-[var(--surface)] border border-[var(--line-strong)] space-y-3">
              <div className="flex items-center justify-between font-mono text-xs text-[var(--ink-3)]">
                <span>ARCHITECTURE BOUNDARY</span>
                <span>QUEUED EXTRACTION</span>
              </div>
              <p className="text-sm text-[var(--ink-2)] leading-relaxed">
                Next.js customer &amp; agent surfaces → Next.js API case/rules engine → Postgres
                append-only event log. Document extraction runs behind an asynchronous queue so a
                slow model never blocks a case.
              </p>
            </div>
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4" data-reveal>
            {[
              {
                icon: IconLoupe,
                step: '01 · Detect the break',
                body: 'Compares marketplace cancellation, seller webhook, gateway batch, and customer bank entry to isolate where funds halted.',
              },
              {
                icon: IconChain,
                step: '02 · Verify both sides',
                body: 'Matches INR amounts, timestamps, and 12–22 char UTR/RRN patterns, flagging missing or truncated codes before blaming the shopper.',
              },
              {
                icon: IconStamp,
                step: '03 · Escalate with deadline',
                body: 'Drafts the exact escalation notice for the party holding the money, complete with applicable SLA deadline and attached proof.',
              },
              {
                icon: IconVerifiedSeal,
                step: '04 · Track to confirmed credit',
                body: 'Cases close only on confirmed issuing-bank credit. Until then, customer and agent see the exact party and countdown.',
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.step}
                  className="rounded-2xl p-6 bg-[var(--surface)] border border-[var(--line)] hover:border-[var(--line-strong)] transition-colors space-y-3"
                >
                  <div className="w-10 h-10 rounded-xl glass-inset flex items-center justify-center text-[var(--ink)]">
                    <Icon size={20} active />
                  </div>
                  <h3 className="font-serif text-2xl text-[var(--ink)]">{card.step}</h3>
                  <p className="text-sm text-[var(--ink-2)] leading-relaxed">{card.body}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ─────────────────────────────────────────────────────────────────────────
          BEAT 6 · TRUST: OFFICIAL GRIEVANCE SCALE, REAL VS MOCKED & PILOT METRICS
      ───────────────────────────────────────────────────────────────────────── */}
      <section
        id="scale-trust"
        data-bg="paper"
        className="py-24 sm:py-32 px-6 sm:px-10 border-t border-[var(--line)] bg-[rgba(250,247,240,0.55)]"
      >
        <div className="max-w-7xl mx-auto space-y-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-end" data-reveal>
            <div className="lg:col-span-7 space-y-4">
              <h2 className="font-serif text-4xl sm:text-5xl leading-[1.04] tracking-[-0.025em] text-[var(--ink)]">
                Why the customer should not be the integration layer.
              </h2>
              <p className="text-sm font-mono text-[var(--ink-3)]">
                Source: {BRIEF_FACTS.nchSource} ({BRIEF_FACTS.nchWindow}). Measures official
                grievance volume, not Dueback addressable market.
              </p>
            </div>
            <div className="lg:col-span-5 grid grid-cols-3 gap-4">
              <div className="rounded-xl p-4 bg-[var(--surface)] border border-[var(--line)]">
                <div className="font-serif text-3xl text-[var(--ink)] tabular-nums">
                  {BRIEF_FACTS.nchTotalCrore}
                </div>
                <div className="font-mono text-[10px] text-[var(--ink-3)] mt-1 uppercase">
                  NCH facilitated
                </div>
              </div>
              <div className="rounded-xl p-4 bg-[var(--surface)] border border-[var(--line)]">
                <div className="font-serif text-3xl text-[var(--ink)] tabular-nums">
                  {BRIEF_FACTS.nchGrievances}
                </div>
                <div className="font-mono text-[10px] text-[var(--ink-3)] mt-1 uppercase">
                  Refund grievances
                </div>
              </div>
              <div className="rounded-xl p-4 bg-[var(--surface)] border border-[var(--line)]">
                <div className="font-serif text-3xl text-[var(--accent)] tabular-nums">
                  {BRIEF_FACTS.nchEcommerceCrore}
                </div>
                <div className="font-mono text-[10px] text-[var(--ink-3)] mt-1 uppercase">
                  E-commerce alone
                </div>
              </div>
            </div>
          </div>

          {/* Transparent Real vs Mocked + Pilot Metrics */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8" data-reveal>
            <div className="lg:col-span-6 rounded-[24px] bg-[var(--surface)] border border-[var(--line-strong)] p-7 space-y-5">
              <div className="flex items-center gap-2.5">
                <IconBank size={18} active className="text-[var(--slate)]" />
                <h3 className="font-serif text-2xl text-[var(--ink)]">
                  Honest Demo Boundary: Real vs. Simulated
                </h3>
              </div>
              <div className="space-y-3 text-sm">
                <div className="p-3.5 rounded-xl bg-[var(--sage-soft)] border border-[rgba(42,107,79,0.2)]">
                  <span className="font-mono text-xs font-medium text-[var(--sage)] block mb-1">
                    REAL IN THIS BUILD
                  </span>
                  <span className="text-[var(--ink)]">
                    Document/SMS reference extraction, 3-state separation, deterministic break
                    detection, escalation drafting, customer live status, and exportable audit log.
                  </span>
                </div>
                <div className="p-3.5 rounded-xl bg-[var(--surface-2)] border border-[var(--line)]">
                  <span className="font-mono text-xs font-medium text-[var(--ink-2)] block mb-1">
                    SIMULATED &amp; LABELLED
                  </span>
                  <span className="text-[var(--ink-2)]">
                    Payment gateway webhooks, acquiring/issuing bank feeds, and the synthetic
                    multi-break operations queue (.example merchants).
                  </span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6 rounded-[24px] bg-[var(--surface)] border border-[var(--line-strong)] p-7 space-y-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-serif text-2xl text-[var(--ink)]">
                  Pilot Metrics Measured Against Baseline
                </h3>
                <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
                  4-Week Shadow Pilot
                </span>
              </div>
              <ul className="divide-y divide-[var(--line)] text-sm">
                {BRIEF_FACTS.pilotMetrics.map((m) => (
                  <li key={m.name} className="py-2.5 flex items-baseline justify-between gap-4">
                    <span className="font-medium text-[var(--ink)]">{m.name}</span>
                    <span className="font-mono text-xs text-[var(--ink-3)] text-right">
                      {m.measure}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Pricing Hypothesis Ticket */}
          <div
            className="rounded-[26px] bg-[var(--surface)] border border-[var(--line-strong)] p-7 sm:p-9 shadow-[var(--shadow-paper)]"
            data-reveal
          >
            <div className="flex flex-wrap items-baseline justify-between gap-4 pb-6 border-b border-[var(--line)]">
              <h3 className="font-serif text-3xl text-[var(--ink)]">
                Commercial Hypothesis{' '}
                <span className="italic text-[var(--ink-2)]">
                  (to validate with design partners)
                </span>
              </h3>
              <span className="font-mono text-xs text-[var(--ink-3)]">
                Priced against measurable support savings, not per seat
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-6">
              {BRIEF_FACTS.pricingHypothesis.map((tier) => (
                <div key={tier.tier} className="space-y-2">
                  <div className="font-mono text-xs uppercase tracking-[0.14em] text-[var(--accent-ink)]">
                    {tier.tier}
                  </div>
                  <div className="font-serif text-3xl text-[var(--ink)]">{tier.range}</div>
                  <p className="text-xs text-[var(--ink-2)] leading-relaxed">{tier.note}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Beat 7 · Closing Dual Invitation */}
          <div
            className="rounded-[28px] bg-[var(--surface-2)] border border-[var(--line-strong)] p-8 sm:p-12 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8"
            data-reveal
          >
            <div className="space-y-2 max-w-xl">
              <h2 className="font-serif text-4xl sm:text-5xl leading-[1.02] text-[var(--ink)]">
                Walk through both live surfaces.
              </h2>
              <p className="text-base text-[var(--ink-2)]">
                See what the shopper sees when a Rs 4,999 refund stalls, then switch desks to
                escalate and close the loop as a support agent.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3.5">
              <Link
                href="/customer"
                data-label="Customer Live Status"
                className="inline-flex items-center gap-2 px-5 py-3.5 rounded-[11px] bg-[var(--surface)] border border-[var(--line-strong)] text-[var(--ink)] text-sm font-medium hover:border-[var(--ink)] transition-colors"
              >
                <span>Open Customer View</span>
                <IconArrowUpRight size={16} />
              </Link>
              <Link
                href="/console"
                data-label="Agent & Operations Console"
                className="inline-flex items-center gap-2 px-5 py-3.5 rounded-[11px] bg-[var(--accent)] text-[var(--surface)] text-sm font-medium hover:bg-[var(--accent-hover)] transition-colors"
              >
                <span>Open Agent &amp; Ops Console</span>
                <IconArrowUpRight size={16} />
              </Link>
            </div>
          </div>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}

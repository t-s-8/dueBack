import Link from 'next/link';
import { RefundOSMark, IconArrowUpRight } from './icons';

export function SiteFooter() {
  return (
    <footer className="relative z-10 ledger-desk-dark text-[var(--ink-on-dark)] border-t border-[var(--line-on-dark)]">
      <div className="max-w-7xl mx-auto px-6 sm:px-10 pt-20 pb-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 pb-16 border-b border-[var(--line-on-dark)]">
          <div className="lg:col-span-6 space-y-5">
            <div className="flex items-center gap-3">
              <RefundOSMark size={30} className="text-[var(--ink-on-dark)]" />
              <span className="font-serif text-3xl tracking-[-0.02em]">
                Refund<span className="italic">OS</span>
              </span>
            </div>
            <p className="font-serif text-3xl sm:text-4xl leading-[1.08] tracking-[-0.02em] max-w-md">
              Existing tools track refunds.{' '}
              <span className="italic text-[var(--ink-on-dark-2)]">
                RefundOS resolves them and proves it.
              </span>
            </p>
            <p className="text-sm text-[var(--ink-on-dark-2)] max-w-md leading-relaxed">
              Moves no money, holds no custody, initiates no payment. Built for Indian marketplaces and large sellers as a neutral cross-party resolution layer.
            </p>
          </div>

          <div className="lg:col-span-3 space-y-3">
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--ink-on-dark-3)]">
              Working Surfaces
            </p>
            <ul className="space-y-2.5 text-sm">
              <li>
                <Link
                  href="/"
                  data-label="Clearinghouse Overview"
                  className="editorial-link text-[var(--ink-on-dark)]"
                >
                  Story & Case Architecture
                </Link>
              </li>
              <li>
                <Link
                  href="/customer"
                  data-label="Customer Live Status"
                  className="editorial-link text-[var(--ink-on-dark)]"
                >
                  Customer Live Status (#RF-2026-4999)
                  <IconArrowUpRight size={14} />
                </Link>
              </li>
              <li>
                <Link
                  href="/console"
                  data-label="Agent & Operations Console"
                  className="editorial-link text-[var(--ink-on-dark)]"
                >
                  Support Agent & Operations Queue
                  <IconArrowUpRight size={14} />
                </Link>
              </li>
            </ul>
          </div>

          <div className="lg:col-span-3 space-y-3">
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--ink-on-dark-3)]">
              Build Context & Pilot Ask
            </p>
            <p className="text-sm text-[var(--ink-on-dark-2)] leading-relaxed">
              CMRIT Code Rush 2.0 · Finance Track · 11–12 December 2026. Team of 3 (Product & Pitch, Frontend, Backend & Rules).
            </p>
            <p className="font-mono text-xs text-[var(--ink-on-dark-3)]">
              Seeking 2 marketplace or large-seller design partners for a 4-week shadow queue pilot.
            </p>
          </div>
        </div>

        <div className="pt-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs font-mono text-[var(--ink-on-dark-3)]">
          <span>
            RefundOS · Deterministic Case Engine · Gateway & bank rails simulated for demo
          </span>
          <span>
            No money movement · No custody · Append-only audit trail
          </span>
        </div>
      </div>
    </footer>
  );
}

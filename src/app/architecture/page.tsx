import { NavBar } from '@/components/nav-bar';
import { SiteFooter } from '@/components/site-footer';
import { ArchitectureGraph } from '@/components/architecture-graph';

const FULL_STACK = [
  'Next.js 16.5 (App Router + Turbopack)',
  'React 19.3 + TypeScript 5',
  'Tailwind CSS v4',
  'GSAP + Lenis',
  '@xyflow/react + dagre',
  'Supabase Postgres (RLS)',
  'jose (HS256 JWT)',
  'Zod v4',
  '@google/genai',
  'Vitest (32 tests)',
];

export default function ArchitecturePage() {
  return (
    <div className="min-h-screen flex flex-col">
      <NavBar />

      <main className="flex-1 pt-24 pb-16 px-4 sm:px-8">
        <div className="max-w-7xl mx-auto space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-[var(--line)]">
            <div className="space-y-1.5">
              <h1 className="font-serif text-4xl sm:text-5xl leading-[1.02] tracking-[-0.025em] text-[var(--ink)]">
                System <span className="italic text-[var(--accent)]">Architecture</span>
              </h1>
              <p className="text-sm sm:text-base text-[var(--ink-2)] max-w-[64ch]">
                Progressive-disclosure map of Dueback across 6 layers and 17 components. Expand from
                the storefront entry point or launch a guided flow to inspect exact modules,
                protocols, and the deterministic AI boundary.
              </p>
            </div>
            <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--ink-3)] shrink-0">
              6 Layers · 17 Components · Zero Money Custody
            </span>
          </div>

          {/* Full Tech Stack Strip */}
          <div className="flex flex-wrap items-center gap-1.5">
            {FULL_STACK.map((item) => (
              <span
                key={item}
                className="px-2.5 py-1 rounded-md bg-[var(--surface)] border border-[var(--line)] font-mono text-[10.5px] text-[var(--ink-2)]"
              >
                {item}
              </span>
            ))}
          </div>

          <ArchitectureGraph />
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}

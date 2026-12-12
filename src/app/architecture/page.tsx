import { NavBar } from '@/components/nav-bar';
import { SiteFooter } from '@/components/site-footer';
import { ArchitectureGraph } from '@/components/architecture-graph';

export default function ArchitecturePage() {
  return (
    <div className="min-h-screen flex flex-col">
      <NavBar />

      <main className="flex-1 pt-24 pb-16 px-4 sm:px-8">
        <div className="max-w-7xl mx-auto space-y-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-[var(--line)]">
            <div className="space-y-1.5">
              <h1 className="font-serif text-4xl sm:text-5xl leading-[1.02] tracking-[-0.025em] text-[var(--ink)]">
                System <span className="italic text-[var(--accent)]">Architecture</span>
              </h1>
              <p className="text-sm sm:text-base text-[var(--ink-2)] max-w-[60ch]">
                Interactive progressive-disclosure map of Dueback. Start from the storefront entry
                point and expand layer by layer to inspect protocols, rules, and storage boundaries.
              </p>
            </div>
            <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
              5 Layers · 11 Components
            </span>
          </div>

          <ArchitectureGraph />
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}

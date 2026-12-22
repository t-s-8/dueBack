import { Suspense } from 'react';
import { EmbedClient, type EmbedRefundPayload } from '@/components/embed-client';
import { verifyWidgetTokenFromValue } from '@/server/auth';
import { getMarketplaceNow, refreshCaseOverdue } from '@/server/clock';
import { caseToEmbedPayload } from '@/server/refund-views';
import { getRepos } from '@/server/repos';

type EmbedLoadResult =
  | { ok: true; orderId: string; initialRefund: EmbedRefundPayload | null }
  | { ok: false; reason: string };

async function loadEmbedSession(token: string): Promise<EmbedLoadResult> {
  let claims: Awaited<ReturnType<typeof verifyWidgetTokenFromValue>>;
  try {
    claims = await verifyWidgetTokenFromValue(token);
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : 'Invalid or expired session token.',
    };
  }

  try {
    const repos = getRepos();
    const [marketplace, found] = await Promise.all([
      repos.marketplaces.findById(claims.marketplaceId),
      repos.cases.findById(claims.marketplaceId, claims.caseId),
    ]);
    if (!marketplace || !found) {
      return { ok: true, orderId: claims.caseId, initialRefund: null };
    }
    if (found.customerId !== claims.customerId) {
      return { ok: false, reason: 'Widget token customer mismatch.' };
    }
    const now = getMarketplaceNow(marketplace);
    const loaded = await refreshCaseOverdue(repos, marketplace, found, now);
    return {
      ok: true,
      orderId: loaded.orderId,
      initialRefund: caseToEmbedPayload(loaded, now),
    };
  } catch {
    return { ok: true, orderId: claims.caseId, initialRefund: null };
  }
}

async function EmbedStatusCard({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; accent?: string }>;
}) {
  const { token, accent } = await searchParams;
  const validAccent =
    typeof accent === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(accent.trim())
      ? accent.trim()
      : undefined;

  if (!token) {
    return (
      <div className="space-y-2">
        <h1 className="font-serif text-2xl text-[var(--ink)]">Session unavailable</h1>
        <p className="text-sm text-[var(--ink-2)]">Missing session token.</p>
      </div>
    );
  }

  const resolved = await loadEmbedSession(token);
  if (!resolved.ok) {
    return (
      <div className="space-y-2">
        <h1 className="font-serif text-2xl text-[var(--ink)]">Session unavailable</h1>
        <p className="text-sm text-[var(--ink-2)]">{resolved.reason}</p>
      </div>
    );
  }

  return (
    <EmbedClient
      token={token}
      orderId={resolved.orderId}
      initialRefund={resolved.initialRefund}
      validAccent={validAccent}
    />
  );
}

export default function EmbedPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; accent?: string }>;
}) {
  return (
    <main className="min-h-screen flex items-center justify-center p-4 sm:p-6">
      {/* Suppress root intro overlay on embed route without modifying root layout */}
      <style>{`.intro{display:none!important}`}</style>
      <script
        dangerouslySetInnerHTML={{
          __html: `document.documentElement.dataset.intro='none';document.documentElement.classList.remove('is-locked');`,
        }}
      />

      <div className="w-full max-w-md rounded-[22px] bg-[var(--surface)] border border-[var(--line-strong)] shadow-[var(--shadow-paper)] overflow-hidden">
        <div className="px-6 py-3.5 bg-[var(--surface-2)] border-b border-[var(--line)] flex items-center justify-between">
          <span className="font-serif text-xl tracking-[-0.02em] text-[var(--ink)]">
            Due<span className="italic">back</span>
          </span>
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--ink-3)]">
            Order Refund Status
          </span>
        </div>

        <div className="p-5 sm:p-6">
          <Suspense
            fallback={
              <div className="space-y-3">
                <div className="h-5 w-32 rounded skeleton" />
                <div className="h-8 w-48 rounded skeleton" />
              </div>
            }
          >
            <EmbedStatusCard searchParams={searchParams} />
          </Suspense>
        </div>
      </div>
    </main>
  );
}

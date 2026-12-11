import { Suspense } from 'react';
import { getRefundByOrderId, verifySessionToken } from '@/lib/server-refunds';
import { formatInr } from '@/lib/dueback-engine';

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

  const verification = token
    ? verifySessionToken(token)
    : { valid: false as const, reason: 'Missing session token.' };

  const refund = verification.valid ? getRefundByOrderId(verification.orderId) : undefined;
  const hasBankReference = Boolean(refund?.bankReference && refund.bankReference.trim().length > 0);

  if (!verification.valid) {
    return (
      <div className="space-y-2">
        <h1 className="font-serif text-2xl text-[var(--ink)]">Session unavailable</h1>
        <p className="text-sm text-[var(--ink-2)]">{verification.reason}</p>
      </div>
    );
  }

  if (!refund) {
    return (
      <div className="space-y-2">
        <p className="font-mono text-xs text-[var(--ink-3)]">{verification.orderId}</p>
        <h1 className="font-serif text-2xl text-[var(--ink)]">No refund recorded yet</h1>
        <p className="text-sm text-[var(--ink-2)]">
          No refund record has been received for order {verification.orderId}.
        </p>
      </div>
    );
  }

  return (
    <>
      <div
        className="flex items-start justify-between gap-4"
        style={validAccent ? { borderLeft: `3px solid ${validAccent}`, paddingLeft: '12px' } : undefined}
      >
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
            Order ID
          </p>
          <h1 className="font-mono text-xl font-medium text-[var(--ink)] mt-1">
            {refund.orderId}
          </h1>
        </div>

        <div className="text-right">
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
            Amount
          </p>
          <p className="font-mono text-2xl font-medium text-[var(--ink)] tabular-nums mt-0.5">
            {formatInr(refund.amount)}
          </p>
        </div>
      </div>

      <div className="pt-5 border-t border-[var(--line)] flex items-center justify-between gap-4">
        <span className="font-mono text-xs uppercase tracking-[0.12em] text-[var(--ink-2)]">
          Verification Status
        </span>

        {hasBankReference ? (
          <span
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg font-mono text-xs font-medium border"
            style={{
              background: 'var(--amber-soft)',
              color: 'var(--amber)',
              borderColor: 'rgba(166, 106, 31, 0.28)',
            }}
          >
            <span
              className="w-2 h-2 rounded-full"
              style={{ background: 'var(--amber)' }}
              aria-hidden="true"
            />
            Claimed
          </span>
        ) : (
          <span
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg font-mono text-xs font-medium border"
            style={{
              background: 'var(--accent-soft)',
              color: 'var(--accent-ink)',
              borderColor: 'var(--accent-border)',
            }}
          >
            <span
              className="w-2 h-2 rounded-full"
              style={{ background: 'var(--accent)' }}
              aria-hidden="true"
            />
            No proof
          </span>
        )}
      </div>
    </>
  );
}

export default function EmbedPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; accent?: string }>;
}) {
  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      {/* Suppress root intro overlay on embed route without modifying root layout */}
      <style>{`.intro{display:none!important}`}</style>
      <script
        dangerouslySetInnerHTML={{
          __html: `document.documentElement.dataset.intro='none';document.documentElement.classList.remove('is-locked');`,
        }}
      />

      <div className="w-full max-w-md rounded-[22px] bg-[var(--surface)] border border-[var(--line-strong)] shadow-[var(--shadow-paper)] overflow-hidden">
        <div className="px-6 py-4 bg-[var(--surface-2)] border-b border-[var(--line)] flex items-center justify-between">
          <span className="font-serif text-xl tracking-[-0.02em] text-[var(--ink)]">
            Due<span className="italic">back</span>
          </span>
          <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--ink-3)]">
            Order Refund Status
          </span>
        </div>

        <div className="p-6 sm:p-7 space-y-6">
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

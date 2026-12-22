'use client';

import { useCallback, useEffect, useState } from 'react';
import { formatInr } from '@/lib/dueback-engine';
import type { CustomerResolutionReport } from '@/lib/resolution-calendar';
import { CustomerResolutionPanel } from '@/components/customer-resolution-report';

export interface EmbedRefundPayload {
  id: string;
  orderId: string;
  amount: number;
  status: string;
  bankReference?: string;
  creditUtr?: string;
  creditNote?: string;
  cancelledAt: string;
  initiatedAt: string;
  referenceAddedAt?: string;
  creditConfirmedAt?: string;
  report?: CustomerResolutionReport;
}

function formatTime(iso?: string): string {
  if (!iso) return 'Pending';
  try {
    return new Date(iso).toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return 'Recorded';
  }
}

export function EmbedClient({
  token,
  orderId,
  initialRefund,
  validAccent,
}: {
  token: string;
  orderId: string;
  initialRefund: EmbedRefundPayload | null;
  validAccent?: string;
}) {
  const [refund, setRefund] = useState<EmbedRefundPayload | null>(initialRefund);
  const [smsInput, setSmsInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const pollStatus = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/v1/embed/status?token=${encodeURIComponent(token)}`,
        { cache: 'no-store' }
      );
      if (!res.ok) return;
      const data = (await res.json()) as { ok?: boolean; refund?: EmbedRefundPayload | null };
      if (data.ok && data.refund !== undefined) {
        setRefund(data.refund);
      }
    } catch {
      /* ignore transient poll failures */
    }
  }, [token]);

  // Refresh every 3 seconds without reloading
  useEffect(() => {
    const timer = setInterval(pollStatus, 3000);
    return () => clearInterval(timer);
  }, [pollStatus]);

  async function handleConfirmSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setFeedback(null);

    try {
      const res = await fetch('/api/v1/embed/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, input: smsInput }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        refund?: EmbedRefundPayload | null;
      };
      if (data.refund) {
        setRefund(data.refund);
      }
      setFeedback({
        ok: Boolean(data.ok),
        text: data.message ?? 'Could not verify bank SMS or UTR.',
      });
      if (data.ok) {
        setSmsInput('');
      }
    } catch {
      setFeedback({ ok: false, text: 'Could not reach Dueback verification.' });
    } finally {
      setSubmitting(false);
    }
  }

  if (!refund) {
    return (
      <div className="space-y-2">
        <p className="font-mono text-xs text-[var(--ink-3)]">{orderId}</p>
        <h1 className="font-serif text-2xl text-[var(--ink)]">No refund recorded yet</h1>
        <p className="text-sm text-[var(--ink-2)]">
          Waiting for refund initiation for order {orderId}.
        </p>
      </div>
    );
  }

  const hasBankRef = Boolean(refund.bankReference && refund.bankReference.trim());
  const isCreditProven =
    Boolean(refund.creditConfirmedAt) && (refund.status === 'resolved' || hasBankRef);

  const timeline = [
    { label: 'Cancelled', time: refund.cancelledAt, done: Boolean(refund.cancelledAt) },
    { label: 'Refund initiated', time: refund.initiatedAt, done: Boolean(refund.initiatedAt) },
    { label: 'Reference added', time: refund.referenceAddedAt, done: hasBankRef },
    { label: 'Credit confirmed', time: refund.creditConfirmedAt, done: isCreditProven },
  ];

  return (
    <div className="space-y-5">
      <div
        className="flex items-start justify-between gap-4"
        style={
          validAccent
            ? { borderLeft: `3px solid ${validAccent}`, paddingLeft: '12px' }
            : undefined
        }
      >
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
            Order ID
          </p>
          <h1 className="font-mono text-xl font-medium text-[var(--ink)] mt-0.5">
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

      {/* Status Row */}
      <div className="pt-4 border-t border-[var(--line)] space-y-2">
        <div className="flex items-center justify-between gap-4">
          <span className="font-mono text-xs uppercase tracking-[0.12em] text-[var(--ink-2)]">
            Status
          </span>

          {isCreditProven ? (
            <span
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg font-mono text-xs font-medium border"
              style={{
                background: 'var(--sage-soft)',
                color: 'var(--sage)',
                borderColor: 'rgba(42, 107, 79, 0.28)',
              }}
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{ background: 'var(--sage)' }}
                aria-hidden="true"
              />
              Proven: credit confirmed
            </span>
          ) : hasBankRef ? (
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
        {isCreditProven && refund.creditNote && (
          <p className="text-right font-mono text-[11px] text-[var(--ink-3)]">
            {refund.creditNote}
          </p>
        )}
      </div>

      {/* Customer SMS / UTR Confirmation Box */}
      {!isCreditProven && (
        <form
          onSubmit={handleConfirmSubmit}
          className="pt-4 border-t border-[var(--line)] space-y-2.5"
        >
          <label
            htmlFor="embed-utr-input"
            className="block text-xs font-medium text-[var(--ink)]"
          >
            Got the money? Paste your bank SMS or UTR
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="embed-utr-input"
              type="text"
              value={smsInput}
              onChange={(e) => setSmsInput(e.target.value)}
              placeholder="e.g. Credited Rs 4999 UTR 634590128841"
              className="flex-1 h-10 px-3 rounded-xl glass-inset font-mono text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)]"
            />
            <button
              type="submit"
              disabled={submitting}
              className="px-4 h-10 rounded-[10px] bg-[var(--ink)] text-[var(--page)] text-xs font-medium hover:bg-[var(--accent)] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {submitting ? 'Checking…' : 'Verify'}
            </button>
          </div>
          {feedback && (
            <p
              role="status"
              className="text-xs font-mono"
              style={{ color: feedback.ok ? 'var(--sage)' : 'var(--accent-ink)' }}
            >
              {feedback.text}
            </p>
          )}
        </form>
      )}

      {/* Small 4-Event Timeline */}
      <div className="pt-4 border-t border-[var(--line)] space-y-2">
        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-3)]">
          Timeline · auto-refreshes every 3s
        </p>
        <ul className="space-y-1.5 text-xs">
          {timeline.map((step) => (
            <li key={step.label} className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-[var(--ink)]">
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{
                    background: step.done
                      ? step.label === 'Credit confirmed'
                        ? 'var(--sage)'
                        : 'var(--ink)'
                      : 'var(--line-strong)',
                  }}
                />
                <span className={step.done ? 'font-medium' : 'text-[var(--ink-3)]'}>
                  {step.label}
                </span>
              </span>
              <span className="font-mono text-[11px] text-[var(--ink-3)] tabular-nums">
                {formatTime(step.time)}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {refund.report && <CustomerResolutionPanel report={refund.report} compact />}
    </div>
  );
}

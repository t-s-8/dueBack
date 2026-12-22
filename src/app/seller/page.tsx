'use client';

import { useCallback, useEffect, useState } from 'react';
import { NavBar } from '@/components/nav-bar';
import { SiteFooter } from '@/components/site-footer';
import { IconDossier, IconReset, IconStamp, IconVerifiedSeal } from '@/components/icons';
import { formatInr } from '@/lib/dueback-engine';

interface SellerRefundItem {
  id: string;
  orderId: string;
  amount: number;
  status: string;
  bankReference?: string;
  creditUtr?: string;
  creditConfirmedAt?: string;
  updatedAt: string;
}

export default function SellerPage() {
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [sellerKey, setSellerKey] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [refunds, setRefunds] = useState<SellerRefundItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [refInputs, setRefInputs] = useState<Record<string, string>>({});
  const [savingOrder, setSavingOrder] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const loadRefunds = useCallback(
    async (keyOverride?: string) => {
      const activeKey = keyOverride ?? sellerKey;
      if (!activeKey) return false;
      try {
        const res = await fetch('/api/v1/seller/refunds', {
          cache: 'no-store',
          headers: { 'x-dueback-key': activeKey },
        });
        if (res.status === 401) {
          setSellerKey(null);
          setAuthError('Invalid API key.');
          return false;
        }
        if (!res.ok) return false;
        const data = (await res.json()) as { refunds?: SellerRefundItem[] };
        if (Array.isArray(data.refunds)) {
          setRefunds(data.refunds);
        }
        setAuthError(null);
        return true;
      } finally {
        setLoading(false);
      }
    },
    [sellerKey]
  );

  useEffect(() => {
    if (!sellerKey) return;
    void loadRefunds(sellerKey);
    const timer = setInterval(() => {
      void loadRefunds(sellerKey);
    }, 3000);
    return () => clearInterval(timer);
  }, [sellerKey, loadRefunds]);

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    const candidate = apiKeyInput.trim();
    if (!candidate) {
      setAuthError('Enter your marketplace API key.');
      return;
    }
    setLoading(true);
    setAuthError(null);
    const ok = await loadRefunds(candidate);
    if (ok) {
      setSellerKey(candidate);
      setApiKeyInput('');
    }
  }

  async function handleMarkProcessed(orderId: string) {
    if (!sellerKey) return;
    const bankReference = (refInputs[orderId] ?? '').trim();
    if (!bankReference) {
      setFeedback({ ok: false, text: `Enter a bank reference (UTR or RRN) for ${orderId}.` });
      return;
    }

    setSavingOrder(orderId);
    setFeedback(null);
    try {
      const res = await fetch('/api/v1/seller/refunds', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-dueback-key': sellerKey,
        },
        body: JSON.stringify({ orderId, bankReference }),
      });
      if (res.status === 401) {
        setSellerKey(null);
        setAuthError('Invalid API key.');
        return;
      }
      const data = (await res.json()) as { ok?: boolean; message?: string; refund?: SellerRefundItem };
      if (!res.ok || !data.ok) {
        setFeedback({ ok: false, text: data.message ?? 'Could not save reference.' });
        return;
      }
      setFeedback({
        ok: true,
        text: `${orderId} marked as processed with reference ${bankReference}. Status is now Claimed.`,
      });
      await loadRefunds(sellerKey);
    } catch {
      setFeedback({ ok: false, text: 'Network error while updating refund.' });
    } finally {
      setSavingOrder(null);
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <NavBar />

      <main className="flex-1 pt-28 pb-24 px-6 sm:px-10">
        <div className="max-w-5xl mx-auto space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[var(--line)]">
            <div className="space-y-2">
              <h1 className="font-serif text-4xl sm:text-5xl leading-[1.02] tracking-[-0.025em] text-[var(--ink)]">
                Seller Refund <span className="italic text-[var(--accent)]">Desk</span>
              </h1>
              <p className="text-sm sm:text-base text-[var(--ink-2)] max-w-[54ch]">
                Attach a bank reference (UTR or RRN) to prove a refund left your settlement rail.
                Adding a reference moves the status to Claimed until the shopper confirms credit.
              </p>
            </div>

            <button
              type="button"
              onClick={() => void loadRefunds()}
              disabled={!sellerKey}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] border border-[var(--line-strong)] bg-[var(--surface)] text-xs font-mono text-[var(--ink)] hover:border-[var(--ink)] transition-colors cursor-pointer self-start sm:self-auto disabled:opacity-50"
            >
              <IconReset size={14} />
              <span>Refresh</span>
            </button>
          </div>

          {!sellerKey ? (
            <form
              onSubmit={handleUnlock}
              className="max-w-md rounded-[22px] bg-[var(--surface)] border border-[var(--line-strong)] p-6 space-y-4 shadow-[var(--shadow-paper)]"
            >
              <div className="space-y-1">
                <h2 className="font-serif text-2xl text-[var(--ink)]">Authenticate Seller Desk</h2>
                <p className="text-xs text-[var(--ink-2)]">
                  Enter your marketplace API key (<code className="font-mono">x-dueback-key</code>)
                  held in memory only.
                </p>
              </div>
              <input
                type="password"
                autoComplete="off"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="DEMO_API_KEY"
                className="w-full h-10 px-3 rounded-xl glass-inset font-mono text-xs text-[var(--ink)]"
              />
              {authError && (
                <p className="text-xs font-mono text-[var(--accent-ink)]">{authError}</p>
              )}
              <button
                type="submit"
                disabled={loading}
                className="px-4 h-10 rounded-[10px] bg-[var(--ink)] text-[var(--page)] text-xs font-medium hover:bg-[var(--accent)] transition-colors cursor-pointer disabled:opacity-50"
              >
                {loading ? 'Connecting…' : 'Connect Seller Desk'}
              </button>
            </form>
          ) : (
            <>
              {feedback && (
            <div
              role="status"
              className={`rounded-xl px-4 py-3 text-xs font-mono border ${
                feedback.ok
                  ? 'bg-[var(--amber-soft)] border-[rgba(166,106,31,0.28)] text-[var(--amber)]'
                  : 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent-ink)]'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {loading ? (
            <div className="space-y-3">
              <div className="h-28 rounded-2xl skeleton" />
              <div className="h-28 rounded-2xl skeleton" />
            </div>
          ) : refunds.length === 0 ? (
            <div className="rounded-[24px] bg-[var(--surface)] border border-[var(--line-strong)] p-10 text-center space-y-2 shadow-[var(--shadow-paper)]">
              <IconDossier size={24} className="mx-auto text-[var(--ink-3)]" />
              <h2 className="font-serif text-2xl text-[var(--ink)]">No refunds in shared store yet</h2>
              <p className="text-sm text-[var(--ink-2)]">
                Cancel an order in ShopKart or send a POST to /api/v1/refunds to see it appear here.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {refunds.map((item) => {
                const isConfirmed = Boolean(item.creditConfirmedAt);
                const isClaimed = !isConfirmed && Boolean(item.bankReference);

                return (
                  <div
                    key={item.orderId}
                    className="rounded-[22px] bg-[var(--surface)] border border-[var(--line-strong)] p-6 shadow-[var(--shadow-paper)] flex flex-col md:flex-row md:items-center justify-between gap-6"
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-mono text-sm font-medium text-[var(--ink)]">
                          {item.orderId}
                        </span>
                        <span className="font-mono text-lg font-medium text-[var(--ink)] tabular-nums">
                          {formatInr(item.amount)}
                        </span>

                        {isConfirmed ? (
                          <span
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-mono text-[11px] border"
                            style={{
                              background: 'var(--sage-soft)',
                              color: 'var(--sage)',
                              borderColor: 'rgba(42, 107, 79, 0.25)',
                            }}
                          >
                            <IconVerifiedSeal size={13} />
                            Proven: credit confirmed
                          </span>
                        ) : isClaimed ? (
                          <span
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-mono text-[11px] border"
                            style={{
                              background: 'var(--amber-soft)',
                              color: 'var(--amber)',
                              borderColor: 'rgba(166, 106, 31, 0.28)',
                            }}
                          >
                            Claimed
                          </span>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-mono text-[11px] border"
                            style={{
                              background: 'var(--accent-soft)',
                              color: 'var(--accent-ink)',
                              borderColor: 'var(--accent-border)',
                            }}
                          >
                            No proof
                          </span>
                        )}
                      </div>

                      <p className="font-mono text-xs text-[var(--ink-2)]">
                        {item.bankReference
                          ? `Seller reference: ${item.bankReference}`
                          : 'No bank reference submitted yet'}
                        {item.creditUtr ? ` · Customer credit UTR: ${item.creditUtr}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 md:min-w-[340px]">
                      <input
                        type="text"
                        value={refInputs[item.orderId] ?? item.bankReference ?? ''}
                        onChange={(e) =>
                          setRefInputs((prev) => ({ ...prev, [item.orderId]: e.target.value }))
                        }
                        placeholder="Enter UTR or RRN (e.g. UTR634590128841)"
                        aria-label={`Bank reference for ${item.orderId}`}
                        className="flex-1 h-10 px-3 rounded-xl glass-inset font-mono text-xs text-[var(--ink)] placeholder:text-[var(--ink-3)]"
                      />
                      <button
                        type="button"
                        disabled={savingOrder === item.orderId}
                        onClick={() => handleMarkProcessed(item.orderId)}
                        className="inline-flex items-center justify-center gap-1.5 px-4 h-10 rounded-[10px] bg-[var(--ink)] text-[var(--page)] text-xs font-medium hover:bg-[var(--accent)] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <IconStamp size={14} />
                        <span>
                          {savingOrder === item.orderId ? 'Saving…' : 'Mark as processed'}
                        </span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
            </>
          )}
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}

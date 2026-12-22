'use client';

import { useEffect, useState } from 'react';
import { DuebackStatus } from '../components/DuebackStatus';

function generateOrderId(): string {
  const suffix = Math.floor(10000 + Math.random() * 90000);
  return `ORD-SK-${suffix}`;
}

export default function MyOrdersPage() {
  const [orderId, setOrderId] = useState<string>('');
  const [cancelled, setCancelled] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [refundToken, setRefundToken] = useState<string | null>(null);
  const [refundBaseUrl, setRefundBaseUrl] = useState<string | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);

  useEffect(() => {
    setOrderId(generateOrderId());
  }, []);

  async function handleCancelOrder() {
    if (cancelled || cancelling || !orderId) return;
    setCancelling(true);
    setCancelled(true);
    setCancelError(null);

    try {
      const res = await fetch('/api/dueback/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId, amount: 4999 }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        token?: string;
        baseUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.token) {
        setCancelError(data.error ?? `Refund tracker unavailable (HTTP ${res.status}).`);
        return;
      }
      setRefundBaseUrl(data.baseUrl ?? null);
      setRefundToken(data.token);
    } catch {
      setCancelError('Could not reach ShopKart cancel endpoint.');
    } finally {
      setCancelling(false);
    }
  }

  function handleResetOrder() {
    setOrderId(generateOrderId());
    setCancelled(false);
    setCancelling(false);
    setRefundToken(null);
    setRefundBaseUrl(null);
    setCancelError(null);
  }

  return (
    <div>
      <header className="sk-header">ShopKart</header>

      <main className="sk-main">
        <h1 className="sk-title">My Orders</h1>

        <section className="sk-card" aria-label={orderId ? `Order ${orderId}` : 'Order'}>
          <div>
            <p className="sk-order-id">Order {orderId || 'Loading…'}</p>
            <h2 className="sk-item">Wireless Earbuds</h2>
            <p className="sk-price">₹4,999</p>
          </div>

          <div className="sk-right">
            <span className={`sk-status ${cancelled ? 'sk-status--cancelled' : ''}`}>
              {cancelled ? 'Cancelled. Refund initiated.' : 'Delivered'}
            </span>

            {!cancelled ? (
              <button
                type="button"
                className="sk-cancel-btn"
                disabled={cancelling || !orderId}
                onClick={handleCancelOrder}
              >
                {cancelling ? 'Cancelling…' : 'Cancel order'}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleResetOrder}
                style={{
                  background: 'transparent',
                  border: '1px solid #d1d5db',
                  borderRadius: '8px',
                  padding: '6px 12px',
                  fontSize: '12px',
                  fontWeight: 600,
                  color: '#374151',
                  cursor: 'pointer',
                }}
              >
                New demo order
              </button>
            )}
          </div>
        </section>

        {cancelError && (
          <section className="sk-tracker" aria-label="Refund tracker error">
            <p style={{ color: '#b91c1c', fontSize: '14px', fontWeight: 500 }}>{cancelError}</p>
          </section>
        )}

        {cancelled && !cancelError && (
          <section className="sk-tracker" aria-label="Refund tracker">
            <h2 className="sk-tracker-title">Refund tracker</h2>
            {refundToken ? (
              <DuebackStatus token={refundToken} baseUrl={refundBaseUrl ?? undefined} />
            ) : (
              <div
                style={{
                  borderRadius: '14px',
                  border: '1px solid #e5e7eb',
                  background: '#faf7f0',
                  padding: '24px',
                  color: '#4b5563',
                  fontSize: '14px',
                }}
              >
                Opening Dueback refund tracker &amp; calendar fault report for {orderId}…
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}

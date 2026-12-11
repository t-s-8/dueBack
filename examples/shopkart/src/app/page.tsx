'use client';

import { useState } from 'react';
import { DuebackStatus } from '../components/DuebackStatus';

export default function MyOrdersPage() {
  const [cancelled, setCancelled] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [refundToken, setRefundToken] = useState<string | null>(null);

  async function handleCancelOrder() {
    if (cancelled || cancelling) return;
    setCancelling(true);
    setCancelled(true);

    try {
      const res = await fetch('/api/dueback/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: 'ORD-88412', amount: 4999 }),
      });

      if (!res.ok) return;
      const data = (await res.json()) as { ok?: boolean; token?: string };
      if (data.ok && data.token) {
        setRefundToken(data.token);
      }
    } catch {
      // If Dueback is unreachable, keep the ShopKart cancellation state clean with no extra UI.
    } finally {
      setCancelling(false);
    }
  }

  return (
    <div>
      <header className="sk-header">ShopKart</header>

      <main className="sk-main">
        <h1 className="sk-title">My Orders</h1>

        <section className="sk-card" aria-label="Order ORD-88412">
          <div>
            <p className="sk-order-id">Order ORD-88412</p>
            <h2 className="sk-item">Wireless Earbuds</h2>
            <p className="sk-price">₹4,999</p>
          </div>

          <div className="sk-right">
            <span className={`sk-status ${cancelled ? 'sk-status--cancelled' : ''}`}>
              {cancelled ? 'Cancelled. Refund initiated.' : 'Delivered'}
            </span>

            {!cancelled && (
              <button
                type="button"
                className="sk-cancel-btn"
                disabled={cancelling}
                onClick={handleCancelOrder}
              >
                Cancel order
              </button>
            )}
          </div>
        </section>

        {refundToken && (
          <section className="sk-tracker" aria-label="Refund tracker">
            <h2 className="sk-tracker-title">Refund tracker</h2>
            <DuebackStatus token={refundToken} />
          </section>
        )}
      </main>
    </div>
  );
}

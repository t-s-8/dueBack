'use client';

import { useState } from 'react';

export default function MyOrdersPage() {
  const [cancelled, setCancelled] = useState(false);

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
                onClick={() => setCancelled(true)}
              >
                Cancel order
              </button>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

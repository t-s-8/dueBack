import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'ShopKart — My Orders',
  description: 'ShopKart online order history',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

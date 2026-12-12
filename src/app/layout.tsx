import type { Metadata } from 'next';
import { DM_Sans, Instrument_Serif, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { introGateScript } from '@/motion/intro-gate';
import { SmoothScroll } from '@/motion/smooth-scroll';
import { Reveals } from '@/motion/reveal';
import { PageTransition } from '@/motion/page-transition';
import { IntroSeal } from '@/components/intro-seal';
import { DuebackProvider } from '@/lib/dueback-store';

const displayFont = Instrument_Serif({
  weight: '400',
  style: ['normal', 'italic'],
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
});

const sansFont = DM_Sans({
  subsets: ['latin'],
  variable: '--font-sans',
  display: 'swap',
});

const monoFont = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Dueback — Refund Resolution Layer for Marketplaces & Large Sellers',
  description:
    'Consolidates order, seller, payment gateway, acquiring bank, and issuing bank records into one verified case file. Detects the break, escalates with a deadline, and tracks to confirmed credit.',
};

const ROUTE_LABELS: Record<string, string> = {
  '/': 'Clearinghouse Overview',
  '/customer': 'Customer Live Status',
  '/seller': 'Seller Refund Desk',
  '/console': 'Agent & Operations Console',
  '/architecture': 'System Architecture',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${displayFont.variable} ${sansFont.variable} ${monoFont.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: introGateScript }} />
      </head>
      <body className="min-h-screen antialiased ledger-desk">
        <DuebackProvider>
          <SmoothScroll />
          <IntroSeal />
          <PageTransition labels={ROUTE_LABELS} />
          {children}
          <Reveals />
        </DuebackProvider>
      </body>
    </html>
  );
}

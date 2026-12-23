'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { DuebackMark, IconArrowUpRight } from './icons';
import { RollText } from '@/motion/text';

const NAV_LINKS = [
  { href: '/', label: 'Overview', transitionLabel: 'Clearinghouse Overview' },
  { href: '/customer', label: 'Customer Status', transitionLabel: 'Customer Live Status' },
  { href: '/seller', label: 'Seller Desk', transitionLabel: 'Seller Refund Desk' },
  { href: '/console', label: 'Agent Console', transitionLabel: 'Agent & Operations Console' },
  { href: '/architecture', label: 'Architecture', transitionLabel: 'System Architecture' },
];

const rawShopkartUrl = process.env.NEXT_PUBLIC_SHOPKART_URL?.trim() ?? '';
const SHOPKART_URL = /^https?:\/\//i.test(rawShopkartUrl) ? rawShopkartUrl : '';

export function NavBar() {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 36);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header className="fixed top-0 inset-x-0 z-50 px-4 sm:px-8 pt-3.5 pointer-events-none">
      <nav
        aria-label="Primary navigation"
        className={`pointer-events-auto mx-auto flex items-center justify-between transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          scrolled
            ? `${SHOPKART_URL ? 'max-w-5xl' : 'max-w-4xl'} rounded-2xl glass-strong px-4 sm:px-5 py-2.5`
            : 'max-w-7xl rounded-2xl px-2 sm:px-4 py-3 bg-transparent border border-transparent'
        }`}
      >
        <Link
          href="/"
          data-label="Clearinghouse Overview"
          className="flex items-center gap-2.5 text-[var(--ink)] group"
        >
          <span className="transition-transform duration-300 group-hover:-rotate-6">
            <DuebackMark size={26} />
          </span>
          <span className="font-serif text-[22px] tracking-[-0.02em] leading-none">
            Due<span className="italic">back</span>
          </span>
        </Link>

        <div className="hidden md:flex items-center gap-1 rounded-xl p-1 glass-inset">
          {NAV_LINKS.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                data-label={item.transitionLabel}
                className={`roll-host relative px-3.5 py-1.5 rounded-lg text-[13px] font-medium transition-colors duration-200 ${
                  active
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                    : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                <span className="flex items-center gap-2">
                  {active && (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-[var(--accent)]"
                      aria-hidden="true"
                    />
                  )}
                  <RollText text={item.label} />
                </span>
              </Link>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {SHOPKART_URL && (
            <a
              href={SHOPKART_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden sm:inline-flex items-center gap-1 whitespace-nowrap px-3 py-1.5 sm:py-2 rounded-[10px] text-xs sm:text-[13px] font-medium glass-inset text-[var(--ink)] hover:bg-[var(--surface)] transition-colors duration-200"
            >
              <span>See it in a store</span>
              <IconArrowUpRight size={13} />
            </a>
          )}
          {pathname !== '/customer' && (
            <Link
              href="/customer"
              data-label="Customer Live Status"
              className="md:hidden whitespace-nowrap px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--ink)] glass-inset"
            >
              Customer
            </Link>
          )}
          <Link
            href={pathname === '/console' ? '/customer' : '/console'}
            data-label={
              pathname === '/console' ? 'Customer Live Status' : 'Agent & Operations Console'
            }
            className="inline-flex items-center gap-1.5 whitespace-nowrap px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-[10px] text-xs sm:text-[13px] font-medium bg-[var(--ink)] text-[var(--page)] hover:bg-[var(--accent)] transition-colors duration-200 active:translate-y-px"
          >
            <span>{pathname === '/console' ? 'Customer View' : 'Console'}</span>
            <IconArrowUpRight size={14} />
          </Link>
        </div>
      </nav>
    </header>
  );
}

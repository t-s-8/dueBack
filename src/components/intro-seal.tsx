'use client';

import { useEffect, useRef, useState } from 'react';
import { gsap } from '@/motion/gsap';
import { finishIntro, lockScroll, revealIntro } from '@/motion/intro-gate';

/**
 * Clearinghouse intro loader:
 * Plays once per session, draws the five-party alignment mark like an engraver's plate,
 * flips the status line ("Assembling ledger" -> "Trail aligned."), and opens a radial
 * aperture to reveal the sunlit paper desk behind it.
 */
export function IntroSeal() {
  const root = useRef<HTMLDivElement>(null);
  const frameRef = useRef<SVGRectElement>(null);
  const linesRef = useRef<SVGPathElement>(null);
  const dotRef = useRef<SVGCircleElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const mode = document.documentElement.dataset.intro;
    if (mode === 'none' || mode === 'done') {
      const rafId = window.requestAnimationFrame(() => setHidden(true));
      return () => window.cancelAnimationFrame(rafId);
    }

    const el = root.current;
    if (!el) return;

    lockScroll('intro');

    const ctx = gsap.context(() => {
      const tl = gsap.timeline();

      if (mode === 'short') {
        tl.to(el, { '--hole': '160vmax', duration: 0.75, ease: 'expo.inOut' }, 0.05)
          .add(revealIntro, 0.25)
          .add(() => {
            finishIntro();
            setHidden(true);
          });
        return;
      }

      const frame = frameRef.current;
      const lines = linesRef.current;

      if (frame) {
        const len = frame.getTotalLength();
        gsap.set(frame, { strokeDasharray: len, strokeDashoffset: len });
        tl.to(frame, { strokeDashoffset: 0, duration: 0.7, ease: 'power2.inOut' }, 0.1);
      }

      if (lines) {
        const len = lines.getTotalLength();
        gsap.set(lines, { strokeDasharray: len, strokeDashoffset: len });
        tl.to(lines, { strokeDashoffset: 0, duration: 0.65, ease: 'power2.out' }, 0.35);
      }

      if (dotRef.current) {
        tl.fromTo(
          dotRef.current,
          { scale: 0, opacity: 0, transformOrigin: 'center center' },
          { scale: 1, opacity: 1, duration: 0.35, ease: 'back.out(2)' },
          0.75
        );
      }

      if (statusRef.current) {
        tl.to(statusRef.current, { yPercent: -100, duration: 0.45, ease: 'power3.inOut' }, 0.95);
      }

      tl.to(el, { '--hole': '160vmax', duration: 0.95, ease: 'expo.inOut' }, 1.25)
        .add(revealIntro, 1.48)
        .add(() => {
          finishIntro();
          setHidden(true);
        });
    }, el);

    return () => {
      ctx.revert();
    };
  }, []);

  if (hidden) return null;

  return (
    <div ref={root} className="intro flex flex-col items-center justify-center gap-6 px-6 select-none" aria-hidden="true">
      <svg width="64" height="64" viewBox="0 0 32 32" fill="none">
        <rect
          ref={frameRef}
          x="4"
          y="4"
          width="24"
          height="24"
          rx="5"
          stroke="#F5F1E8"
          strokeWidth="1.1"
        />
        <path
          ref={linesRef}
          d="M9 11.5h14M9 16h9.5M9 20.5h14"
          stroke="#F5F1E8"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
        <circle ref={dotRef} cx="22.5" cy="16" r="2.6" fill="#B83B28" />
      </svg>

      <div className="flex flex-col items-center gap-2">
        <span
          className="font-mono text-[11px] uppercase tracking-[0.28em]"
          style={{ color: 'rgba(245, 241, 232, 0.55)' }}
        >
          Clearinghouse Folio · Case #RF-2026-4999
        </span>
        <div className="h-5 overflow-hidden text-center">
          <div ref={statusRef} className="flex flex-col">
            <span className="h-5 font-serif italic text-base leading-5" style={{ color: '#F5F1E8' }}>
              Assembling five ledgers…
            </span>
            <span className="h-5 font-serif italic text-base leading-5" style={{ color: '#F5F1E8' }}>
              Break located.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

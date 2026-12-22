'use client';

import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { gsap, prefersReducedMotion } from './gsap';

export function RollText({ text }: { text: string }) {
  return (
    <span className="roll" aria-label={text}>
      {[...text].map((ch, i) => {
        const c = ch === ' ' ? '\u00A0' : ch;
        return (
          <span key={i} className="roll__cell" aria-hidden="true" style={{ '--i': i } as CSSProperties}>
            <span className="roll__char">
              {c}
              <span className="roll__copy">{c}</span>
            </span>
          </span>
        );
      })}
    </span>
  );
}

export function FillText({
  as = 'p',
  className,
  children,
}: {
  as?: 'p' | 'h2' | 'h3' | 'div';
  className?: string;
  children: string;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion()) return;
    const words = el.querySelectorAll<HTMLElement>('.fill-word');
    const to = getComputedStyle(el).color;
    const from =
      getComputedStyle(document.documentElement).getPropertyValue('--ink-3').trim() ||
      'rgba(24,26,29,0.28)';
    const tw = gsap.fromTo(
      words,
      { color: from },
      {
        color: to,
        ease: 'none',
        stagger: 0.12,
        scrollTrigger: { trigger: el, start: 'top 85%', end: 'bottom 45%', scrub: 0.6 },
      }
    );
    return () => {
      tw.scrollTrigger?.kill();
      tw.kill();
    };
  }, []);

  const words: ReactNode[] = children.split(' ').map((w, i) => (
    <span key={i} className="fill-word">
      {w}{' '}
    </span>
  ));
  if (as === 'h2') {
    return (
      <h2 ref={ref as React.RefObject<HTMLHeadingElement>} className={className}>
        {words}
      </h2>
    );
  }
  if (as === 'h3') {
    return (
      <h3 ref={ref as React.RefObject<HTMLHeadingElement>} className={className}>
        {words}
      </h3>
    );
  }
  if (as === 'div') {
    return (
      <div ref={ref as React.RefObject<HTMLDivElement>} className={className}>
        {words}
      </div>
    );
  }
  return (
    <p ref={ref as React.RefObject<HTMLParagraphElement>} className={className}>
      {words}
    </p>
  );
}

export function fitText(el: HTMLElement) {
  el.style.whiteSpace = 'nowrap';
  el.style.width = 'max-content';
  const parent = el.parentElement;
  if (!parent) return;
  const cs = getComputedStyle(parent);
  const avail = parent.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const size = parseFloat(getComputedStyle(el).fontSize);
  if (el.offsetWidth > 0 && avail > 0) {
    el.style.fontSize = `${(size * avail) / el.offsetWidth}px`;
  }
}

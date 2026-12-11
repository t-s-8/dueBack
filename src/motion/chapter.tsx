'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { gsap, ScrollTrigger, prefersReducedMotion } from './gsap';

export type Build = (ctx: {
  tl: gsap.core.Timeline;
  el: HTMLElement;
  q: (sel: string) => Element[];
}) => void;

export function chapterTimeline(
  trigger: Element,
  start = 'top top',
  end = 'bottom bottom',
  scrub: number | boolean = 0.8
) {
  const tl = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: { trigger, start, end, scrub },
  });
  tl.to({}, { duration: 1 }, 0);
  return tl;
}

const SPECIAL = new Set([
  'data',
  'overwrite',
  'parent',
  'immediateRender',
  'lazy',
  'startAt',
  'delay',
  'stagger',
  'duration',
  'ease',
  'onUpdate',
  'onUpdateParams',
  'callbackScope',
  'runBackwards',
]);

export function primeDom(tl: gsap.core.Timeline) {
  const seen = new Set<Element>();
  const tweens = (tl.getChildren(true, true, false) as gsap.core.Tween[]).sort(
    (a, b) => a.startTime() - b.startTime()
  );
  for (const t of tweens) {
    const targets = t.targets() as unknown[];
    if (!targets.length || !targets.every((x) => x instanceof Element)) continue;
    const fresh = (targets as Element[]).filter((x) => !seen.has(x));
    if (fresh.length !== targets.length) continue;
    fresh.forEach((x) => seen.add(x));
    const from = t.vars.startAt as gsap.TweenVars | undefined;
    if (!from) continue;
    const vars: gsap.TweenVars = {};
    for (const [k, v] of Object.entries(from)) {
      if (!SPECIAL.has(k)) vars[k] = v;
    }
    gsap.set(fresh, vars);
  }
}

export function Chapter({
  id,
  vh = 260,
  className,
  back,
  front,
  build,
  flow = false,
  tone,
}: {
  id?: string;
  vh?: number;
  className?: string;
  back?: ReactNode;
  front?: ReactNode;
  build?: Build;
  flow?: boolean;
  tone?: 'paper' | 'dark';
}) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion() || !build) return;
    const ctx = gsap.context(() => {
      const tl = flow ? chapterTimeline(el, 'top 85%', 'bottom bottom') : chapterTimeline(el);
      build({ tl, el, q: gsap.utils.selector(el) });
      primeDom(tl);
    }, el);
    ScrollTrigger.refresh();
    return () => {
      ctx.revert();
    };
  }, [build, flow]);

  if (flow) {
    return (
      <section id={id} data-bg={tone} ref={ref} className={`ch ch--flow ${className ?? ''}`}>
        {front}
      </section>
    );
  }

  return (
    <section
      id={id}
      data-bg={tone}
      ref={ref}
      className={`ch ${className ?? ''}`}
      style={{ height: `${vh}svh` }}
    >
      <div className="ch__back">{back}</div>
      <div className="ch__front">{front}</div>
    </section>
  );
}

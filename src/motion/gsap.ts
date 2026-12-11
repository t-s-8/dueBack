import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import { CustomEase } from 'gsap/CustomEase';

if (typeof window !== 'undefined') {
  gsap.registerPlugin(ScrollTrigger, SplitText, CustomEase);
  CustomEase.create('InOut', '.75,0,.25,1');
  CustomEase.create('Out', '.22,1,.36,1');
  CustomEase.create('In', '.5,0,.75,0');
  CustomEase.create('dive', '.6,0,0,1');
}

export const DUR = { s: 0.4, m: 0.8, l: 1.2 } as const;
export const STAGGER = 0.09;
export const MOTION_BP = 992;

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function splitMasked(
  target: Element,
  type: 'chars' | 'words' | 'lines' | 'words,chars' | 'lines,words',
  mask: 'chars' | 'words' | 'lines'
) {
  const split = SplitText.create(target, { type, mask });
  for (const m of split.masks as HTMLElement[]) {
    Object.assign(m.style, { padding: '0 .12em .14em', margin: '0 -.12em -.14em' });
  }
  return split;
}

export { gsap, ScrollTrigger, SplitText };

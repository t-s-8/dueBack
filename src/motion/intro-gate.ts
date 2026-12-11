export const INTRO_KEY = 'refundos-intro-seen';

export const introGateScript = `(function(){var d=document.documentElement;d.classList.add('js');try{var q=location.search.indexOf('shot=')>-1;var r=matchMedia('(prefers-reduced-motion: reduce)').matches;d.dataset.intro=(q||r)?'none':(sessionStorage.getItem('${INTRO_KEY}')?'short':'long')}catch(e){d.dataset.intro='none'}setTimeout(function(){d.classList.add('motion-fallback')},6000)})();`;

export function afterIntro(fn: () => void, event: 'intro:reveal' | 'intro:done' = 'intro:reveal') {
  if (typeof document === 'undefined') return () => {};
  const d = document.documentElement;
  if (d.dataset.intro === 'none' || d.dataset.intro === 'done') {
    fn();
    return () => {};
  }
  let ran = false;
  const once = () => {
    if (!ran) {
      ran = true;
      fn();
    }
  };
  window.addEventListener(event, once, { once: true });
  window.addEventListener('intro:done', once, { once: true });
  return () => {
    window.removeEventListener(event, once);
    window.removeEventListener('intro:done', once);
  };
}

export function revealIntro() {
  window.dispatchEvent(new Event('intro:reveal'));
}

export function finishIntro() {
  try {
    sessionStorage.setItem(INTRO_KEY, '1');
  } catch {
    /* private mode */
  }
  document.documentElement.dataset.intro = 'done';
  unlockScroll('intro');
  window.dispatchEvent(new Event('intro:done'));
}

const owners = new Set<string>();
type LenisLike = { stop: () => void; start: () => void };
const lenis = () => (window as unknown as { __lenis?: LenisLike }).__lenis;

export function lockScroll(owner: string) {
  owners.add(owner);
  document.documentElement.classList.add('is-locked');
  lenis()?.stop();
}

export function unlockScroll(owner: string) {
  owners.delete(owner);
  if (owners.size) return;
  document.documentElement.classList.remove('is-locked');
  lenis()?.start();
}

export const isScrollLocked = () => owners.size > 0;

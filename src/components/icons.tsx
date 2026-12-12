import type { SVGProps } from 'react';

/*
 * Dueback custom SVG icon set — drawn in one archival clearinghouse hand.
 * 24×24 grid · 1.4px stroke · round caps/joins · currentColor · characterful open gaps & off-register washes.
 * Zero external icon libraries.
 */

type IconProps = SVGProps<SVGSVGElement> & { active?: boolean; size?: number };

const base = (size = 20, rest: SVGProps<SVGSVGElement>) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.4,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true as const,
  ...rest,
});

/** Dueback engraved mark: five-party hairline folio with a central alignment notch. */
export function DuebackMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect
        x="4"
        y="4"
        width="24"
        height="24"
        rx="5"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path d="M9 11.5h14M9 16h9.5M9 20.5h14" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="22.5" cy="16" r="2.6" fill="var(--accent)" />
      <path d="M16 2v4M16 26v4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" opacity="0.45" />
    </svg>
  );
}

/** Open circle check at one o'clock — verified credit or rule match. */
export function IconVerifiedSeal({ active, size, ...rest }: IconProps) {
  return (
    <svg {...base(size, rest)}>
      {active && <circle cx="12.6" cy="12.4" r="7.5" fill="var(--sage)" opacity="0.16" stroke="none" />}
      <path d="M17.8 5.1A8.8 8.8 0 1 0 20.5 9.6" />
      <path d="m8.2 12.4 2.7 2.6L20.2 5.4" />
    </svg>
  );
}

/** Archival loupe with offset lens highlight — inspecting a break. */
export function IconLoupe({ active, size, ...rest }: IconProps) {
  return (
    <svg {...base(size, rest)}>
      {active && <circle cx="10.8" cy="10.8" r="5.5" fill="var(--accent)" opacity="0.14" stroke="none" />}
      <path d="M15.4 6.2a6.4 6.4 0 1 0 1.4 6.8" />
      <path d="M15.5 15.5 20.5 20.5" />
      <path d="M8.8 9.2h3.4" />
    </svg>
  );
}

/** Folio dossier with folded corner and ledger lines. */
export function IconDossier({ active, size, ...rest }: IconProps) {
  return (
    <svg {...base(size, rest)}>
      {active && <rect x="6.5" y="4.8" width="12" height="15.5" rx="1.5" fill="var(--accent)" opacity="0.12" stroke="none" />}
      <path d="M6 4.5a1.5 1.5 0 0 1 1.5-1.5h6.8L18.5 7.2V19.5a1.5 1.5 0 0 1-1.5 1.5h-9.5A1.5 1.5 0 0 1 6 19.5V4.5Z" />
      <path d="M14 3v4.2h4.2" />
      <path d="M9.2 11.4h5.8M9.2 15h4.2" />
    </svg>
  );
}

/** Split rail break — two ledger tracks that fail to meet. */
export function IconBreak({ active, size, ...rest }: IconProps) {
  return (
    <svg {...base(size, rest)}>
      {active && <circle cx="12" cy="12" r="6" fill="var(--accent)" opacity="0.15" stroke="none" />}
      <path d="M3.5 12h5.2l1.6-3.2 3.1 6.4 1.9-3.2h5.2" />
      <circle cx="12" cy="12" r="8.8" strokeDasharray="3 3" opacity="0.45" />
    </svg>
  );
}

/** Clearinghouse stamp with handle & base plate. */
export function IconStamp({ active, size, ...rest }: IconProps) {
  return (
    <svg {...base(size, rest)}>
      {active && <rect x="5" y="14" width="14" height="4.5" rx="1" fill="var(--accent)" opacity="0.18" stroke="none" />}
      <path d="M10.2 12.5V8.8a2.3 2.3 0 1 1 3.6 0v3.7" />
      <path d="M5.2 15.5a2 2 0 0 1 2-2h9.6a2 2 0 0 1 2 2v1.8H5.2v-1.8Z" />
      <path d="M4 20h16" />
    </svg>
  );
}

/** Deadline hourglass / SLA clock with an open rim. */
export function IconDeadline({ active, size, ...rest }: IconProps) {
  return (
    <svg {...base(size, rest)}>
      {active && <circle cx="12.5" cy="12.5" r="7" fill="var(--amber)" opacity="0.14" stroke="none" />}
      <path d="M18.3 5.7A8.8 8.8 0 1 0 20.8 12" />
      <path d="M12 7.5v4.8l3.2 2" />
      <circle cx="19.5" cy="6.2" r="1.3" fill="var(--accent)" stroke="none" />
    </svg>
  );
}

/** Softly curved arrow shaft. */
export function IconArrow({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size, rest)}>
      <path d="M4.5 12.2c4.6-.4 9.5-.3 14.6 0" />
      <path d="m13.8 6.6 5.4 5.6-5.4 5.4" />
    </svg>
  );
}

/** Diagonal external/open folio arrow. */
export function IconArrowUpRight({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size, rest)}>
      <path d="M7 17C10.5 13.2 13.8 10 17 7" />
      <path d="M9.5 6.8H17.2V14.5" />
    </svg>
  );
}

/** Evidence upload tray with rising receipt sheet. */
export function IconUploadReceipt({ active, size, ...rest }: IconProps) {
  return (
    <svg {...base(size, rest)}>
      {active && <rect x="6" y="13.5" width="12" height="5" rx="1" fill="var(--accent)" opacity="0.12" stroke="none" />}
      <path d="M12 14.5V4.8" />
      <path d="m8.4 8.2 3.6-3.7 3.6 3.7" />
      <path d="M4.5 14.5v3.5a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3.5" />
    </svg>
  );
}

/** Five-party rail linkage icon. */
export function IconChain({ active, size, ...rest }: IconProps) {
  return (
    <svg {...base(size, rest)}>
      {active && <circle cx="12" cy="12" r="3" fill="var(--accent)" opacity="0.2" stroke="none" />}
      <circle cx="5.2" cy="12" r="2.2" />
      <circle cx="12" cy="6.2" r="2.2" />
      <circle cx="12" cy="17.8" r="2.2" />
      <circle cx="18.8" cy="12" r="2.2" />
      <path d="M7 10.6 10.3 7.6M13.7 7.6 17 10.6M7 13.4 10.3 16.4M13.7 16.4 17 13.4" />
    </svg>
  );
}

/** Bank / ledger columns with pediment hairline. */
export function IconBank({ active, size, ...rest }: IconProps) {
  return (
    <svg {...base(size, rest)}>
      {active && <rect x="5" y="10" width="14" height="8" fill="var(--slate)" opacity="0.14" stroke="none" />}
      <path d="M3.5 9.2 12 4.2l8.5 5" />
      <path d="M5 10v8M9.7 10v8M14.3 10v8M19 10v8" />
      <path d="M3.5 19.2h17" />
    </svg>
  );
}

/** Export / download dossier sheet. */
export function IconExport({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size, rest)}>
      <path d="M12 4.5v9.8" />
      <path d="m8.4 10.9 3.6 3.7 3.6-3.7" />
      <path d="M4.5 16v2.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5V16" />
    </svg>
  );
}

/** Reset / return arrow with open tail. */
export function IconReset({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size, rest)}>
      <path d="M4.5 11.5a7.5 7.5 0 1 1 2.2 5.4" />
      <path d="M4.2 6.5v5h5" />
    </svg>
  );
}

/** Storefront awning & window. */
export function IconStore({ active, size, ...rest }: IconProps) {
  return (
    <svg {...base(size, rest)}>
      {active && <rect x="5" y="10" width="14" height="9" fill="currentColor" opacity="0.12" stroke="none" />}
      <path d="M4 9.5 5.6 5h12.8L20 9.5" />
      <path d="M4 9.5a2.4 2.4 0 0 0 4 1.6 2.4 2.4 0 0 0 4 0 2.4 2.4 0 0 0 4 0 2.4 2.4 0 0 0 4-1.6" />
      <path d="M5.5 11.5V19h13v-7.5" />
      <path d="M10 19v-4.5h4V19" />
    </svg>
  );
}

/** Plus / expand glyph. */
export function IconPlus({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size, rest)}>
      <path d="M12 5.5v13M5.5 12h13" />
    </svg>
  );
}

/** Minus / collapse glyph. */
export function IconMinus({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size, rest)}>
      <path d="M5.5 12h13" />
    </svg>
  );
}

/** Close X glyph. */
export function IconClose({ size, ...rest }: IconProps) {
  return (
    <svg {...base(size, rest)}>
      <path d="M6.5 6.5 17.5 17.5M17.5 6.5 6.5 17.5" />
    </svg>
  );
}

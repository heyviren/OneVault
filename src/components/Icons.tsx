import { useId, type SVGProps } from 'react';

type P = SVGProps<SVGSVGElement>;
const base = (props: P) => ({
  width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true, ...props,
});

/** A padlock with a V on it. Its circles have radii of 34, 21 and 13, each about 1.618 times the next. */
export const Logo = (p: P) => {
  // Every copy needs its own gradient: one inside a hidden sidebar would not paint the others.
  const gold = `gold${useId().replace(/\W/g, '')}`;
  return (
    <svg {...base(p)} viewBox="0 0 64 64" stroke="none">
      <linearGradient id={gold} gradientUnits="userSpaceOnUse" x1="-34" y1="-48" x2="34" y2="47"><stop stopColor="#ffe3ab" /><stop offset="0.55" stopColor="#f6bd6a" /><stop offset="1" stopColor="#d98a2b" /></linearGradient>
      <rect width="64" height="64" rx="14" fill="#1b1812" />
      <g transform="translate(32 32.2) scale(0.486)">
        <path d="M-17 -8V-27A17 17 0 0 1 17 -27V-8" fill="none" stroke={`url(#${gold})`} strokeWidth="8" />
        <circle cy="13" r="34" fill={`url(#${gold})`} />
        <path d="M-13.8 2.3 0 28 13.8 2.3" fill="none" stroke="#1b1812" strokeWidth="9.5" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
};
export const Key = (p: P) => <svg {...base(p)}><circle cx="7.5" cy="15.5" r="4.5" /><path d="m10.7 12.3 8.8-8.8M16 6l3 3M14 8l2 2" /></svg>;
export const Card = (p: P) => <svg {...base(p)}><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20M6 15h4" /></svg>;
export const Note = (p: P) => <svg {...base(p)}><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M8 13h8M8 17h5" /></svg>;
export const Wallet = (p: P) => <svg {...base(p)}><path d="M18 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5M16.5 14h.01" /></svg>;
export const House = (p: P) => <svg {...base(p)}><path d="M4 11v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M2.5 12 12 3.5l9.5 8.5M10 21v-6h4v6" /></svg>;
export const Grid = (p: P) => <svg {...base(p)}><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>;
export const Star = (p: P & { filled?: boolean }) => {
  const { filled, ...rest } = p;
  return <svg {...base(rest)} fill={filled ? 'currentColor' : 'none'}><path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z" /></svg>;
};
export const Shield = (p: P) => <svg {...base(p)}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="m9 12 2 2 4-4" /></svg>;
export const Dice = (p: P) => <svg {...base(p)}><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="8.5" cy="8.5" r="1.2" fill="currentColor" /><circle cx="15.5" cy="15.5" r="1.2" fill="currentColor" /><circle cx="12" cy="12" r="1.2" fill="currentColor" /></svg>;
export const Gear = (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>;
export const Spark = (p: P) => <svg {...base(p)}><path d="M11 4l1.9 5.1L18 11l-5.1 1.9L11 18l-1.9-5.1L4 11l5.1-1.9zM19 15v5M16.5 17.5h5" /></svg>;
export const Calendar = (p: P) => <svg {...base(p)}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>;
export const Lock = (p: P) => <svg {...base(p)}><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>;
export const Search = (p: P) => <svg {...base(p)}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>;
export const Plus = (p: P) => <svg {...base(p)}><path d="M12 5v14M5 12h14" /></svg>;
export const Copy = (p: P) => <svg {...base(p)}><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" /></svg>;
export const Eye = (p: P) => <svg {...base(p)}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>;
export const EyeOff = (p: P) => <svg {...base(p)}><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.8 9.8 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2" /></svg>;
export const External = (p: P) => <svg {...base(p)}><path d="M14 3h7v7M21 3l-9 9M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5" /></svg>;
export const Trash = (p: P) => <svg {...base(p)}><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /></svg>;
export const Back = (p: P) => <svg {...base(p)}><path d="M15 18l-6-6 6-6" /></svg>;
export const Refresh = (p: P) => <svg {...base(p)}><path d="M21 12a9 9 0 1 1-2.6-6.4M21 3v6h-6" /></svg>;
export const Warn = (p: P) => <svg {...base(p)}><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><path d="M12 9v4M12 17h.01" /></svg>;
export const Person = (p: P) => <svg {...base(p)}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>;
export const Bank = (p: P) => <svg {...base(p)}><path d="m3 9 9-6 9 6zM5 9v9M10 9v9M14 9v9M19 9v9M3 21h18" /></svg>;
export const Tag = (p: P) => <svg {...base(p)}><path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z" /><path d="M7.5 7.5h.01" /></svg>;
export const Face = (p: P) => <svg {...base(p)}><path d="M3 8V6a3 3 0 0 1 3-3h2M16 3h2a3 3 0 0 1 3 3v2M21 16v2a3 3 0 0 1-3 3h-2M8 21H6a3 3 0 0 1-3-3v-2M8.5 9v1.5M15.5 9v1.5M12 9v4h-1M8.5 16a5 5 0 0 0 7 0" /></svg>;
export const Users = (p: P) => <svg {...base(p)}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18.5 14.5A6.5 6.5 0 0 1 21.5 20" /></svg>;
export const Photo = (p: P) => <svg {...base(p)}><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8.5" cy="9.5" r="1.5" /><path d="m4 18 5-5 3 3 4-4 5 5" /></svg>;
export const LogOut = (p: P) => <svg {...base(p)}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></svg>;
export const Share = (p: P) => <svg {...base(p)}><path d="M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2" /></svg>;
export const Dots = (p: P) => <svg {...base(p)}><circle cx="5" cy="12" r="1" fill="currentColor" /><circle cx="12" cy="12" r="1" fill="currentColor" /><circle cx="19" cy="12" r="1" fill="currentColor" /></svg>;
export const Folder = (p: P) => <svg {...base(p)}><path d="M3 6a1 1 0 0 1 1-1h5l2 3h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" /></svg>;
export const Pen = (p: P) => <svg {...base(p)}><path d="M4 20l1-5L16 4l4 4L9 19zM13 7l4 4" /></svg>;
export const File = (p: P) => <svg {...base(p)}><path d="m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4L14.5 7" /></svg>;
export const Link = (p: P) => <svg {...base(p)}><path d="M10 14a4 4 0 0 0 5.7 0l4-4A4 4 0 0 0 14 4.3l-1 1M14 10a4 4 0 0 0-5.7 0l-4 4A4 4 0 0 0 10 19.7l1-1" /></svg>;
export const Table = (p: P) => <svg {...base(p)}><rect x="3" y="4" width="18" height="16" rx="1" /><path d="M3 10h18M3 15h18M12 4v16" /></svg>;
export const Checklist = (p: P) => <svg {...base(p)}><path d="m3 6 1.5 1.5L7 5M3 16l1.5 1.5L7 15M11 6h10M11 16h10" /></svg>;
export const Bullets = (p: P) => <svg {...base(p)}><path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01" /></svg>;
export const Archive = (p: P) => <svg {...base(p)}><path d="M3 5h18v4H3zM5 9v11h14V9M10 13h4" /></svg>;
export const Clock = (p: P) => <svg {...base(p)}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;

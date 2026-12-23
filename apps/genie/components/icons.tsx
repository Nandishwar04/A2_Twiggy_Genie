import type { ReactNode } from "react";

const icon = (d: ReactNode) => function Icon({ className = "size-5" }: { className?: string }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 ${className}`}>{d}</svg>;
};
export const SearchIcon = icon(<><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></>);
export const MicIcon = icon(<><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>);
export const CloseIcon = icon(<path d="m6 6 12 12M18 6 6 18" />);
export const BackIcon = icon(<path d="M19 12H5m6-6-6 6 6 6" />);
export const PlusIcon = icon(<path d="M12 5v14M5 12h14" />);
export const MinusIcon = icon(<path d="M5 12h14" />);
export const ClockIcon = icon(<><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>);
export const PinIcon = icon(<><path d="M12 21s7-6.2 7-11.500a7 7 0 1 0-14 0C5 14.800 12 21 12 21Z" /><circle cx="12" cy="9.500" r="2.300" /></>);
export const BagIcon = icon(<><path d="M5.500 8h13l1 12.500h-15Z" /><path d="M8.500 10.500V7a3.500 3.500 0 0 1 7 0v3.500" /></>);
export const UserIcon = icon(<><circle cx="12" cy="8" r="4" /><path d="M4.500 20.500c1-4 4-6 7.500-6s6.500 2 7.500 6" /></>);
export const ShieldIcon = icon(<><path d="M12 3 5 6v5.500c0 4.500 3 7.800 7 9.500 4-1.700 7-5 7-9.500V6Z" /><path d="m9 12 2.200 2.200L15.200 10" /></>);
export const AlertIcon = icon(<><path d="M12 4 2.800 20h18.400Z" /><path d="M12 10v4.500M12 17.300v.1" /></>);
export const CheckIcon = icon(<path d="m5 12.500 4.500 4.500L19 7.500" />);
export const SunIcon = icon(<><circle cx="12" cy="12" r="4" /><path d="M12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M5.300 18.700l1.400-1.400M17.300 6.700l1.400-1.400" /></>);
export const MoonIcon = icon(<path d="M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500Z" />);
export const SlidersIcon = icon(<><path d="M4 7h9M18 7h2M4 17h2M11 17h9" /><circle cx="15.500" cy="7" r="2.300" /><circle cx="8.500" cy="17" r="2.300" /></>);
export const StarIcon = ({ className = "size-4" }: { className?: string }) => <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={`shrink-0 ${className}`}><path d="m12 2.800 2.800 6 6.500.8-4.800 4.500 1.300 6.500L12 17.400l-5.800 3.200 1.300-6.500L2.700 9.600l6.500-.8Z" /></svg>;
/** Genie: the two leaves of the logo, with a face. */
export const GenieFace = ({ className = "size-7" }: { className?: string }) => (
  <svg viewBox="0 0 40 40" aria-hidden="true" className={`shrink-0 ${className}`}>
    <path d="M20 13C20 6.500 15.500 3 9 3c0 6.500 4.500 10 11 10Z" fill="var(--color-lime)" /><path d="M20 13c0-5 3.500-8.500 10-8.500C30 10 26 13 20 13Z" fill="var(--color-mango)" />
    <circle cx="20" cy="25" r="12.500" fill="var(--color-papaya)" /><circle cx="15.500" cy="24" r="1.800" fill="var(--color-on-accent)" /><circle cx="24.500" cy="24" r="1.800" fill="var(--color-on-accent)" />
    <path d="M15.500 29c2.500 2.600 6.500 2.600 9 0" fill="none" stroke="var(--color-on-accent)" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

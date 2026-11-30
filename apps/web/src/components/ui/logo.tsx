import { useId } from "react";

export function Wordmark({ size = 26 }: { size?: number }) {
  return (
    <span className="font-heading font-bold tracking-[-0.5px] text-ink" style={{ fontSize: size }}>
      Waypoint
    </span>
  );
}

/** The product in one glyph: an origin, the travel radius around it, and one waypoint sitting on that radius. */
export function LogoMark({ size = 28 }: { size?: number }) {
  const cut = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="shrink-0 text-ink">
      <mask id={cut}>
        <rect width="24" height="24" fill="#fff" />
        <circle cx="18.6" cy="5.4" r="4.4" fill="#000" />
      </mask>
      <circle cx="12" cy="12" r="9.2" fill="none" stroke="currentColor" strokeWidth="2" mask={`url(#${cut})`} />
      <circle cx="12" cy="12" r="2.6" fill="currentColor" />
      <circle cx="18.6" cy="5.4" r="2.8" fill="var(--link)" />
    </svg>
  );
}

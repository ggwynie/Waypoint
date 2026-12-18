"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { ButtonLink } from "@/components/ui/button";
import { LogoMark, Wordmark } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { FitExplorer } from "./fit-explorer";
import { sampleItems } from "./sample";

// The three things Waypoint does that a listing site does not, each with its number.
const FACTS = [
  { value: "5 parts", text: "behind every Fit score, each one shown" },
  { value: "1–100 km", text: "radius, from your home or campus" },
  { value: "7, 3, 1", text: "days before a deadline, a reminder" },
];

const delay = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

/**
 * Landing page at `/` for visitors who are not signed in (R1.6): one screen on a laptop or larger,
 * scrolling only where the screen is too short to hold it. The listing on it is a labelled example.
 */
export function Landing() {
  const [now] = useState(() => Date.now());
  const items = useMemo(() => sampleItems(now), [now]);
  const [selectedId, setSelectedId] = useState(items[0].id);

  return (
    <div className="lp-root box-border flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-sm focus:bg-hole focus:px-3 focus:py-2">
        Skip to content
      </a>
      <header className="mx-auto box-border flex h-[72px] w-full max-w-[1200px] shrink-0 items-center gap-3 px-6">
        <span className="flex items-center gap-2.5">
          <LogoMark />
          <Wordmark size={22} />
        </span>
        <span className="flex-1" />
        <ThemeToggle height={40} compact />
        <ButtonLink href="/login" variant="quiet" className="lp-press h-10 font-semibold whitespace-nowrap text-ink max-sm:hidden">
          Log in
        </ButtonLink>
        <ButtonLink href="/signup" variant="primary" className="lp-press whitespace-nowrap">
          Create account
        </ButtonLink>
      </header>

      <main id="main" className="mx-auto box-border flex min-h-0 w-full max-w-[1200px] flex-1 items-center px-6 py-8 lg:py-2">
        <div className="grid w-full items-center gap-10 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-16">
          <div className="flex flex-col gap-6">
            <h1 className="lp-enter m-0 font-heading text-[clamp(34px,min(4.4vw,7.4vh),56px)] leading-[1.04] font-bold tracking-[-1.5px] text-balance">
              Internships, seminars and competitions that fit you, before registration closes
            </h1>
            <p className="lp-enter m-0 max-w-[50ch] text-[17px] leading-relaxed text-muted2" style={delay(80)}>
              Waypoint scores each listing out of 100 for your major, interests, distance and deadline, shows you the working, and reminds you before it closes. For university students in Indonesia from semester 5.
            </p>
            <div className="lp-enter flex flex-col gap-3 sm:flex-row" style={delay(160)}>
              <ButtonLink href="/signup" variant="primary" size="lg" className="lp-press">
                Create your account
              </ButtonLink>
              <ButtonLink href="/login" variant="ghost" size="lg" className="lp-press">
                Log in
              </ButtonLink>
            </div>
            <dl className="lp-enter m-0 grid grid-cols-3 gap-4 border-t border-line pt-5 sm:gap-6" style={delay(240)}>
              {FACTS.map((f) => (
                <div key={f.value} className="flex flex-col gap-1">
                  <dt className="wp-num font-heading text-lg sm:text-[22px] leading-tight font-bold text-ink">{f.value}</dt>
                  <dd className="m-0 text-[13px] leading-snug text-muted">{f.text}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="lp-enter flex min-w-0 flex-col gap-2" style={delay(200)}>
            <FitExplorer items={items} selectedId={selectedId} onSelect={setSelectedId} />
            <p className="m-0 text-xs leading-normal text-faint">Example listings for a semester 5 Computer Science student, 25 km radius from campus.</p>
          </div>
        </div>
      </main>

      <footer className="mx-auto box-border flex w-full max-w-[1200px] shrink-0 flex-wrap items-center gap-x-4 gap-y-1 px-6 pb-4 text-[13px] text-muted">
        <span>Built by Last Minutes Commit for STACK 2026.</span>
        <span className="flex-1" />
        <span>Listings link back to their source and drop off when the deadline passes.</span>
      </footer>
    </div>
  );
}

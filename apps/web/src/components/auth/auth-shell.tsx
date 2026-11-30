"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { CityMap3D } from "@/components/map/city-map-3d";
import { AuthArt } from "./auth-art";
import { LogoMark, Wordmark } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import type { LatLng } from "@/components/map/geometry";

type Preview = { title: string; sub: string; radiusKm: number; anchor: LatLng; origin: LatLng | null; originKind: "home" | "campus"; homeLabel?: string };

function useMedia(query: string) {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Height of an element, kept current on resize; the 3D map needs a number, not a CSS length. */
function useHeight<T extends HTMLElement>() {
  const [el, setEl] = useState<T | null>(null);
  const [h, setH] = useState(0);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setH(Math.round(e.contentRect.height)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, h] as const;
}

function Brand() {
  return (
    <header className="flex items-center gap-2.5">
      <LogoMark />
      <Wordmark size={22} />
      <span className="flex-1" />
      <ThemeToggle />
    </header>
  );
}

/**
 * Log in, sign up and password screens. From 1024 px the mascot panel sits left of the form;
 * below that the form is one centred column under a short band of the mascot.
 */
function FormLayout({ children }: { children: ReactNode }) {
  const wide = useMedia("(min-width: 1024px)");
  return (
    <div className="relative box-border min-h-dvh overflow-hidden [background:var(--auth-ground)] lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(540px,1.1fr)]">
      {wide && (
        <section className="box-border min-w-0 p-4 lg:sticky lg:top-0 lg:h-dvh">
          <AuthArt />
        </section>
      )}
      <div className="relative mx-auto box-border flex min-h-dvh w-full max-w-[500px] min-w-0 flex-col px-6 py-6 sm:px-10 lg:max-w-[560px] lg:px-12 lg:py-8">
        <Brand />
        {!wide && (
          <div className="mt-6">
            <AuthArt band />
          </div>
        )}
        <main className="flex flex-1 flex-col pt-8 pb-10 md:pt-10 lg:justify-center lg:py-10">{children}</main>
        <p className="m-0 text-center text-[13px] leading-relaxed text-faint lg:text-left">
          Waypoint ranks internships, seminars, calls for papers and competitions near your campus by how well they fit you.
        </p>
      </div>
    </div>
  );
}

/**
 * Auth layout. Setup (`live` with a `preview`) shows the live map, which answers the choices being
 * made: beside the form from 1024 px, under it below that. Every other auth screen uses FormLayout.
 */
export function AuthShell({ children, preview, live = false }: { children: ReactNode; preview?: Preview; live?: boolean }) {
  const wide = useMedia("(min-width: 1024px)");
  const tablet = useMedia("(min-width: 768px)");
  const [mapBox, mapH] = useHeight<HTMLDivElement>();
  if (!live || !preview) return <FormLayout>{children}</FormLayout>;
  // Header, form and (below 1024 px) the map share one column, so their edges line up.
  const column = "mx-auto box-border w-full max-w-[640px] px-6 sm:px-10";

  const map = (height: number) => (
    <CityMap3D
      items={[]}
      anchor={preview.anchor}
      origin={preview.origin}
      campus={preview.originKind === "campus" ? preview.anchor : null}
      originKind={preview.originKind}
      homeLabel={preview.homeLabel}
      radiusKm={preview.radiusKm}
      selectedId={null}
      onSelect={() => {}}
      height={height}
      ringChip
    />
  );

  return (
    <div className="box-border min-h-dvh [background:var(--auth-ground)] lg:grid lg:grid-cols-[minmax(560px,1fr)_minmax(0,1.3fr)]">
      <div className={`${column} flex min-w-0 flex-col py-6 lg:mx-0 lg:min-h-dvh lg:justify-self-center lg:py-8`}>
        <Brand />
        <main className="flex flex-1 flex-col py-10 md:pt-14 md:pb-8 lg:py-10">{children}</main>
      </div>
      <section aria-label="Map preview" className={wide ? "box-border flex min-w-0 flex-col gap-3 p-4 lg:sticky lg:top-0 lg:h-dvh" : `${column} flex flex-col gap-3 pb-10`}>
        <div className="px-1 lg:pt-2">
          <h2 className="m-0 font-heading text-xl font-bold">{preview.title}</h2>
          <p className="m-0 mt-1 text-sm text-muted2">{preview.sub}</p>
        </div>
        {wide ? (
          <div ref={mapBox} className="min-h-0 flex-1">
            {mapH > 0 && map(mapH)}
          </div>
        ) : (
          map(tablet ? 400 : 360)
        )}
      </section>
    </div>
  );
}

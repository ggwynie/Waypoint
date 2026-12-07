"use client";

import { useSyncExternalStore, type ReactNode } from "react";
import { AuthArt } from "./auth-art";
import { LogoMark, Wordmark } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";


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
 * Log in, sign up, password and setup screens. From 1024 px the mascot panel sits left of the form;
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

/** Auth layout for log in, sign up, password screens and setup: the interactive mascot panel beside the form (D-41). */
export function AuthShell({ children }: { children: ReactNode }) {
  return <FormLayout>{children}</FormLayout>;
}

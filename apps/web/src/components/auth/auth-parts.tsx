"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { FacebookMark, GoogleMark } from "@/components/ui/brand-icons";
import { demoAvailable, enabledProviders, signInWithProvider, type OAuthProvider } from "@/lib/auth";

/** Shared pieces of the log in, sign up and password screens, so the four read as one flow. */

/** Standalone text link with a 44 px tall touch area; the text itself stays small. */
export const AUTH_LINK = "inline-flex min-h-11 items-center font-semibold underline underline-offset-2";

export function AuthHeading({ title, sub }: { title: string; sub: ReactNode }) {
  return (
    <div className="mb-2 text-center lg:text-left">
      {/* 28 px at 320 wide, 40 px from about 445 wide up. */}
      <h1 className="m-0 font-heading text-[clamp(28px,9vw,40px)] leading-[1.1] tracking-[-1px] text-balance">{title}</h1>
      <p className="m-0 mt-3 text-[15px] leading-relaxed text-muted2">{sub}</p>
    </div>
  );
}

/** Form-level problem (not tied to one field): what went wrong and, when there is one, the way out. */
export function AuthAlert({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-field bg-warn-bg px-3.5 py-3 text-sm leading-snug text-warn">
      {children}
    </div>
  );
}

/** Neutral notice, e.g. after an account was deleted. */
export function AuthNotice({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="rounded-field border border-line2 bg-inset px-3.5 py-3 text-sm text-ink2">
      {children}
    </div>
  );
}

/** The quiet line under a form that switches to the other screen. */
export function AuthSwitch({ children }: { children: ReactNode }) {
  return <p className="m-0 mt-1 text-center text-sm text-muted2">{children}</p>;
}

export function OrDivider({ children = "or" }: { children?: ReactNode }) {
  return (
    <div className="flex items-center gap-3 text-[13px] text-muted">
      <span className="h-px flex-1 bg-line2" />
      {children}
      <span className="h-px flex-1 bg-line2" />
    </div>
  );
}

const PROVIDERS: Record<OAuthProvider, { label: string; Mark: typeof GoogleMark }> = {
  google: { label: "Google", Mark: GoogleMark },
  facebook: { label: "Facebook", Mark: FacebookMark },
};

/**
 * Other ways in, under the main button: each provider switched on in Supabase, then the shared demo
 * account when one is set up. Renders nothing when there is neither.
 */
export function AltSignIn({ onError, onDemo, disabled }: { onError: (message: string) => void; onDemo: () => Promise<void>; disabled?: boolean }) {
  const [providers, setProviders] = useState<OAuthProvider[]>([]);
  const [demo, setDemo] = useState(false);
  const [busy, setBusy] = useState<OAuthProvider | "demo" | null>(null);
  useEffect(() => {
    let live = true;
    enabledProviders().then((p) => live && setProviders(p));
    demoAvailable().then((d) => live && setDemo(d));
    return () => {
      live = false;
    };
  }, []);
  if (!providers.length && !demo) return null;
  return (
    <div className="flex flex-col gap-3">
      <OrDivider>{providers.length ? "or continue with" : "or"}</OrDivider>
      {providers.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-3">
          {providers.map((p) => {
            const { label, Mark } = PROVIDERS[p];
            return (
              <Button
                key={p}
                size="lg"
                loading={busy === p}
                disabled={disabled || (busy !== null && busy !== p)}
                onClick={async () => {
                  setBusy(p);
                  const err = await signInWithProvider(p);
                  if (err) {
                    setBusy(null);
                    onError(err.message);
                  }
                }}
              >
                <Mark />
                {label}
              </Button>
            );
          })}
        </div>
      )}
      {demo && (
        <Button
          size="lg"
          className="w-full"
          loading={busy === "demo"}
          disabled={disabled || (busy !== null && busy !== "demo")}
          onClick={async () => {
            setBusy("demo");
            await onDemo();
            setBusy(null);
          }}
        >
          Try the demo account
        </Button>
      )}
    </div>
  );
}

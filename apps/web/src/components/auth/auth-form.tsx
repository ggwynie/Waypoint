"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Field, PasswordField } from "@/components/ui/form";
import { LockIcon, MailIcon, UserIcon } from "@/components/ui/icons";
import { logIn, logInDemo, recentSignup, resendConfirmation, signUp } from "@/lib/auth";
import { AltSignIn, AUTH_LINK, AuthAlert, AuthHeading, AuthNotice, AuthSwitch } from "./auth-parts";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Log in and Sign up forms. */
export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [f, setF] = useState({ name: "", email: "", pass: "" });
  const [submitted, setSubmitted] = useState(false);
  const [server, setServer] = useState<{ field: "email" | "password" | "form"; message: string; canResend?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [inbox, setInbox] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [demoBusy, setDemoBusy] = useState(false);
  const signup = mode === "signup";

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("error") === "link_expired")
      setServer({ field: "form", message: "This link expired. Enter your email and send a new one.", canResend: true });
    if (params.get("deleted") === "1") setNotice("Your account and data were deleted.");
    // Sign up → log in → setup: the new account's email is filled in here.
    const created = params.get("created") === "1", confirmed = params.get("confirmed") === "1";
    if (!signup && (created || confirmed)) {
      setNotice(confirmed ? "Email confirmed. Log in to set up your feed." : "Account created. Log in to set up your feed.");
      const fresh = recentSignup();
      if (fresh) setF((cur) => ({ ...cur, email: fresh.email }));
    }
  }, [signup]);

  async function resend() {
    if (emailBad) return setSubmitted(true);
    setBusy(true);
    const res = await resendConfirmation(f.email);
    setBusy(false);
    if (!res.ok) return setServer(res);
    setResent(true);
    setInbox(f.email.trim());
  }

  const emailBad = !EMAIL_RE.test(f.email);
  const passBad = signup ? f.pass.length < 8 : f.pass.length === 0;
  const nameBad = signup && !f.name.trim();
  const errors = {
    name: submitted && nameBad ? "Enter your name." : undefined,
    email: submitted && emailBad ? (f.email ? "Check the email format, for example name@example.com." : "Enter your email.") : server?.field === "email" ? server.message : undefined,
    pass: submitted && passBad ? (signup ? "Use at least 8 characters." : "Enter your password.") : server?.field === "password" ? server.message : undefined,
  };

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setF({ ...f, [k]: e.target.value });
    setServer(null);
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (emailBad || passBad || nameBad) return setSubmitted(true);
    setBusy(true);
    if (signup) {
      const res = await signUp(f.name, f.email, f.pass);
      setBusy(false);
      if (!res.ok) return setServer(res);
      if (res.checkInbox) return setInbox(f.email.trim());
      qc.clear();
      return router.push("/login?created=1");
    }
    const res = await logIn(f.email, f.pass);
    setBusy(false);
    if (!res.ok) return setServer(res);
    if (res.checkInbox) return setInbox(f.email.trim());
    qc.clear();
    router.push(res.needsSetup ? "/setup" : "/home");
  }

  async function tryDemo() {
    setServer(null);
    setDemoBusy(true);
    const res = await logInDemo();
    setDemoBusy(false);
    if (!res.ok) return setServer({ field: "form", message: res.message });
    if (res.checkInbox) return;
    qc.clear();
    router.push(res.needsSetup ? "/setup" : "/home");
  }

  if (inbox)
    return (
      <div role="status" className="flex flex-col gap-5">
        <AuthHeading
          title="Check your inbox"
          sub={
            <>
              {resent ? "We sent a new link to " : "We sent a confirmation link to "}
              <span className="font-semibold text-ink">{inbox}</span>. Open it on this device, then log in to set up your feed. The link works once.
            </>
          }
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="ghost" size="lg" onClick={resend} loading={busy}>
            Send a new link
          </Button>
          <Link href="/login" className={`${AUTH_LINK} px-2 text-sm`} onClick={() => setInbox(null)}>
            Back to log in
          </Link>
        </div>
        {server?.field === "form" && <AuthAlert>{server.message}</AuthAlert>}
      </div>
    );

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <AuthHeading
        title={signup ? "Create your account" : "Welcome back"}
        sub={signup ? "Takes a minute. Then four short questions so your feed fits you." : "Log in to pick up your feed, saved items and reminders."}
      />
      {!signup && notice && <AuthNotice>{notice}</AuthNotice>}
      {signup && <Field label="Full name" icon={<UserIcon size={18} />} autoComplete="name" value={f.name} onChange={set("name")} error={errors.name} />}
      <Field label="Email" icon={<MailIcon size={18} />} type="email" autoComplete="email" inputMode="email" spellCheck={false} value={f.email} onChange={set("email")} error={errors.email} />
      <PasswordField label="Password" icon={<LockIcon size={18} />} autoComplete={signup ? "new-password" : "current-password"} value={f.pass} onChange={set("pass")} error={errors.pass} hint={signup ? "At least 8 characters." : undefined} />
      {!signup && (
        <Link href="/forgot-password" className={`${AUTH_LINK} -my-2 self-start text-sm text-link`}>
          Forgot password?
        </Link>
      )}
      {server?.field === "form" && (
        <AuthAlert>
          <span>{server.message}</span>
          {server.canResend && (
            <Button size="sm" onClick={resend} loading={busy}>
              Send a new link
            </Button>
          )}
        </AuthAlert>
      )}
      <Button type="submit" variant="primary" size="lg" className="mt-2 w-full" loading={busy} disabled={demoBusy}>
        {signup ? "Create account" : "Log in"}
      </Button>
      <AltSignIn onError={(message) => setServer({ field: "form", message })} onDemo={tryDemo} disabled={busy} />
      <AuthSwitch>
        {signup ? "Already have an account? " : "New to Waypoint? "}
        <Link href={signup ? "/login" : "/signup"} className={AUTH_LINK}>
          {signup ? "Log in" : "Create an account"}
        </Link>
      </AuthSwitch>
    </form>
  );
}

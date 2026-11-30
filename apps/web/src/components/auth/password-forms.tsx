"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Field, PasswordField } from "@/components/ui/form";
import { LockIcon, MailIcon } from "@/components/ui/icons";
import { requestPasswordReset, updatePassword } from "@/lib/auth";
import { AUTH_LINK, AuthAlert, AuthHeading, AuthSwitch } from "./auth-parts";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function FormAlert({ message }: { message?: string }) {
  return message ? <AuthAlert>{message}</AuthAlert> : null;
}

/** Forgot password (R1.1). The answer is the same whether or not the account exists. */
export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | undefined>();

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("error") === "link_expired") setProblem("That reset link expired or was already used. Ask for a new one.");
  }, []);

  const bad = !EMAIL_RE.test(email);
  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (bad) return setSubmitted(true);
    setBusy(true);
    const res = await requestPasswordReset(email);
    setBusy(false);
    if (!res.ok) return setProblem(res.message);
    setProblem(undefined);
    setSentTo(email.trim());
  }

  if (sentTo)
    return (
      <div role="status" className="flex flex-col gap-5">
        <AuthHeading
          title="Check your inbox"
          sub={
            <>
              If an account uses <span className="font-semibold text-ink">{sentTo}</span>, we sent it a link to set a new password. Open it on this device. The link works once.
            </>
          }
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="ghost" size="lg" onClick={() => submit()} loading={busy}>
            Send a new link
          </Button>
          <Link href="/login" className={`${AUTH_LINK} px-2 text-sm`}>
            Back to log in
          </Link>
        </div>
        <FormAlert message={problem} />
      </div>
    );

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <AuthHeading title="Reset your password" sub="Enter the email you signed up with. We'll send a link to set a new password." />
      <Field
        label="Email"
        icon={<MailIcon size={18} />}
        type="email"
        autoComplete="email"
        value={email}
        onChange={(e) => {
          setEmail(e.target.value);
          setProblem(undefined);
        }}
        error={submitted && bad ? (email ? "Check the email format, for example name@example.com." : "Enter your email.") : undefined}
      />
      <FormAlert message={problem} />
      <Button type="submit" variant="primary" size="lg" className="mt-2 w-full" loading={busy}>
        Send reset link
      </Button>
      <AuthSwitch>
        Remembered it?{" "}
        <Link href="/login" className={AUTH_LINK}>
          Log in
        </Link>
      </AuthSwitch>
    </form>
  );
}

/** Target of the reset link, which has already opened a session. */
export function ResetPasswordForm() {
  const router = useRouter();
  const qc = useQueryClient();
  const [pass, setPass] = useState("");
  const [again, setAgain] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [server, setServer] = useState<{ field: "email" | "password" | "form"; message: string } | null>(null);

  const short = pass.length < 8;
  const mismatch = again !== pass;
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (short || mismatch) return setSubmitted(true);
    setBusy(true);
    const res = await updatePassword(pass);
    setBusy(false);
    if (!res.ok) return setServer(res);
    if (res.checkInbox) return;
    qc.clear();
    router.push(res.needsSetup ? "/setup" : "/home");
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <AuthHeading title="Set a new password" sub="You'll stay logged in on this device." />
      <PasswordField
        label="New password"
        icon={<LockIcon size={18} />}
        autoComplete="new-password"
        value={pass}
        onChange={(e) => {
          setPass(e.target.value);
          setServer(null);
        }}
        error={submitted && short ? "Use at least 8 characters." : server?.field === "password" ? server.message : undefined}
        hint="At least 8 characters."
      />
      <PasswordField label="Type it again" icon={<LockIcon size={18} />} autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} error={submitted && !short && mismatch ? "The two passwords don't match." : undefined} />
      {server?.field === "form" && (
        <AuthAlert>
          <span>{server.message}</span>
          <Link href="/forgot-password" className={`${AUTH_LINK} text-warn`}>
            Get a new link
          </Link>
        </AuthAlert>
      )}
      <Button type="submit" variant="primary" size="lg" className="mt-2 w-full" loading={busy}>
        Save new password
      </Button>
    </form>
  );
}

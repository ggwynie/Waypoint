"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Field, PasswordField } from "@/components/ui/form";
import { requestPasswordReset, updatePassword } from "@/lib/auth";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function FormAlert({ message }: { message?: string }) {
  return message ? (
    <div role="alert" className="text-[13px] text-warn">
      {message}
    </div>
  ) : null;
}

/** Step 1 of R1.1 reset: ask for the email. The answer is the same whether or not the account exists. */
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
      <div role="status" className="flex max-w-[440px] flex-col gap-4">
        <h1 className="m-0 font-heading text-4xl tracking-[-1px]">Check your inbox</h1>
        <p className="m-0 text-[15px] leading-normal text-muted2">
          If an account uses <span className="font-semibold text-ink">{sentTo}</span>, we sent it a link to set a new password. Open it on this device. The link works once.
        </p>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="ghost" onClick={() => submit()} loading={busy}>
            Send a new link
          </Button>
          <Link href="/login" className="flex items-center px-2 text-sm font-semibold underline">
            Back to log in
          </Link>
        </div>
        <FormAlert message={problem} />
      </div>
    );

  return (
    <form onSubmit={submit} noValidate className="flex max-w-[440px] flex-col gap-4">
      <div>
        <h1 className="m-0 font-heading text-4xl tracking-[-1px]">Reset your password</h1>
        <div className="mt-1.5 text-[15px] text-muted2">Enter the email you signed up with. We&apos;ll send a link to set a new password.</div>
      </div>
      <Field
        label="Email"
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
      <Button type="submit" variant="primary" className="!h-[50px] !text-base" loading={busy}>
        Send reset link
      </Button>
      <div className="text-sm text-muted2">
        Remembered it?{" "}
        <Link href="/login" className="font-semibold underline">
          Log in
        </Link>
      </div>
    </form>
  );
}

/** Step 2: the reset link opened a session; set the new password, then continue into the app. */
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
    <form onSubmit={submit} noValidate className="flex max-w-[440px] flex-col gap-4">
      <div>
        <h1 className="m-0 font-heading text-4xl tracking-[-1px]">Set a new password</h1>
        <div className="mt-1.5 text-[15px] text-muted2">You&apos;ll stay logged in on this device.</div>
      </div>
      <PasswordField
        label="New password"
        autoComplete="new-password"
        value={pass}
        onChange={(e) => {
          setPass(e.target.value);
          setServer(null);
        }}
        error={submitted && short ? "Use at least 8 characters." : server?.field === "password" ? server.message : undefined}
        hint="At least 8 characters."
      />
      <PasswordField label="Type it again" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} error={submitted && !short && mismatch ? "The two passwords don't match." : undefined} />
      {server?.field === "form" && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-[13px] text-warn">
          {server.message}
          <Link href="/forgot-password" className="font-semibold underline">
            Get a new link
          </Link>
        </div>
      )}
      <Button type="submit" variant="primary" className="!h-[50px] !text-base" loading={busy}>
        Save new password
      </Button>
    </form>
  );
}

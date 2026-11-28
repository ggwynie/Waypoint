"use client";

import { AuthShell } from "@/components/auth/auth-shell";
import { loginPreview } from "@/components/auth/default-preview";
import { ForgotPasswordForm } from "@/components/auth/password-forms";
import { isDemo } from "@/lib/api";
import { useRefData } from "@/lib/hooks/queries";

export default function ForgotPasswordPage() {
  const { campuses } = useRefData();
  return (
    <AuthShell preview={loginPreview(isDemo ? campuses.data?.[0] : undefined)}>
      <ForgotPasswordForm />
    </AuthShell>
  );
}

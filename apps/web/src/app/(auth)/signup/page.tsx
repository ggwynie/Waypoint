"use client";

import { AuthForm } from "@/components/auth/auth-form";
import { AuthShell } from "@/components/auth/auth-shell";
import { loginPreview } from "@/components/auth/default-preview";
import { isDemo } from "@/lib/api";
import { useRefData } from "@/lib/hooks/queries";

export default function SignupPage() {
  const { campuses } = useRefData();
  return (
    <AuthShell preview={loginPreview(isDemo ? campuses.data?.[0] : undefined)}>
      <AuthForm mode="signup" />
    </AuthShell>
  );
}

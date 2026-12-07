import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { supabaseServer } from "@/lib/supabase/server";
import { hasSupabase } from "@/lib/supabase/env";

// Only these pages may follow a link; anything else in ?next= is ignored (no open redirect).
const NEXT_ALLOWED = new Set(["/reset-password", "/home"]);

/** Target of the confirmation and password-reset emails and of provider sign-in: confirmed → log in (then setup), reset → new password, provider → home (which sends a new account to setup); expired → log in with a message. */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const fail = NextResponse.redirect(new URL("/login?error=link_expired", url.origin));
  if (!hasSupabase) return fail;

  const supabase = await supabaseServer();
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;

  const { error } = code
    ? await supabase.auth.exchangeCodeForSession(code)
    : tokenHash && type
      ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
      : { error: new Error("missing code") };

  if (error) return type === "recovery" || url.searchParams.get("next") ? NextResponse.redirect(new URL("/forgot-password?error=link_expired", url.origin)) : fail;
  const next = url.searchParams.get("next") ?? (type === "recovery" ? "/reset-password" : "");
  if (NEXT_ALLOWED.has(next)) return NextResponse.redirect(new URL(next, url.origin));
  // Sign-up confirmation: the email is confirmed; the person logs in next, then sets up (D-41).
  await supabase.auth.signOut({ scope: "local" });
  return NextResponse.redirect(new URL("/login?confirmed=1", url.origin));
}

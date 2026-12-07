import { DEMO_EMAIL } from "./api/mock/fixtures";
import { DEMO_STORE_KEY, getDemoSession, resetDemoStore, setDemoSession } from "./api/mock/server";
import { supabaseBrowser } from "./supabase/client";
import { SUPABASE_KEY, SUPABASE_URL, hasSupabase } from "./supabase/env";

/* Auth. With the Supabase env set, sign up, log in, log out and password reset use Supabase Auth;
 * without it, a demo session in localStorage. While NEXT_PUBLIC_API_URL is empty, app data comes from
 * the demo API, so a real session is also mirrored into the demo session it expects. */

export type AuthResult =
  | { ok: true; needsSetup: boolean; checkInbox?: false }
  | { ok: true; checkInbox: true }
  | { ok: false; field: "email" | "password" | "form"; message: string; canResend?: boolean };

const NETWORK: AuthResult = { ok: false, field: "form", message: "Couldn't reach the server. Try again." };

type SupaError = { code?: string; message?: string; status?: number } | null;

/** Maps Supabase Auth errors to user-facing messages. */
export function authMessage(err: SupaError, mode: "login" | "signup"): Extract<AuthResult, { ok: false }> {
  const code = err?.code ?? "";
  const msg = (err?.message ?? "").toLowerCase();
  if (code === "user_already_exists" || code === "email_exists" || msg.includes("already registered"))
    return { ok: false, field: "email", message: "An account with this email exists. Log in instead." };
  if (code === "weak_password" || msg.includes("password should"))
    return { ok: false, field: "password", message: "Use at least 8 characters, with letters and numbers." };
  if (code === "email_address_invalid" || msg.includes("invalid email"))
    return { ok: false, field: "email", message: "Check the email format, for example name@example.com." };
  if (code === "email_not_confirmed")
    return { ok: false, field: "form", message: "Confirm your email first. Check your inbox.", canResend: true };
  if (code === "invalid_credentials" || msg.includes("invalid login"))
    return { ok: false, field: "password", message: "Email or password is wrong." };
  if (code === "over_email_send_rate_limit") {
    const wait = msg.match(/after (\d+) seconds?/)?.[1];
    // Without a wait, the project's hourly email cap is spent (Supabase's built-in mailer allows only a few).
    return { ok: false, field: "form", message: wait ? `Wait ${wait} seconds, then try again.` : "We can't send another email right now. Try again later." };
  }
  if (code === "over_request_rate_limit" || err?.status === 429)
    return { ok: false, field: "form", message: "Too many tries. Wait a minute and try again." };
  if (!err?.status || err.status >= 500 || msg.includes("fetch")) return NETWORK as Extract<AuthResult, { ok: false }>;
  return { ok: false, field: "form", message: mode === "signup" ? "Couldn't create the account. Try again." : "Couldn't log you in. Try again." };
}

function hasDemoProfile() {
  try {
    const raw = window.localStorage.getItem(DEMO_STORE_KEY);
    return !!raw && (JSON.parse(raw) as { profile: unknown }).profile !== null;
  } catch {
    return false;
  }
}
function hasDemoStore() {
  try {
    return window.localStorage.getItem(DEMO_STORE_KEY) !== null;
  } catch {
    return false;
  }
}

/** Mirror a real Supabase user into the demo session the demo API reads. */
function mirror(email: string, name: string) {
  const prev = getDemoSession();
  if (!prev || prev.email.toLowerCase() !== email.toLowerCase()) resetDemoStore(false);
  setDemoSession({ email, name });
}

export async function logIn(email: string, password: string): Promise<AuthResult> {
  if (!password) return { ok: false, field: "password", message: "Enter your password." };
  if (hasSupabase) {
    try {
      const { data, error } = await supabaseBrowser().auth.signInWithPassword({ email: email.trim(), password });
      if (error || !data.user) return authMessage(error, "login");
      const name = (data.user.user_metadata?.display_name as string | undefined) ?? email.split("@")[0];
      mirror(data.user.email ?? email.trim(), name);
      return { ok: true, needsSetup: await needsSetup() };
    } catch {
      return NETWORK;
    }
  }
  await new Promise((r) => setTimeout(r, 300));
  const fresh = recentSignup();
  const name =
    email.trim().toLowerCase() === DEMO_EMAIL ? "Rani Putri" : fresh?.email.toLowerCase() === email.trim().toLowerCase() && fresh.name ? fresh.name : email.split("@")[0];
  const prev = getDemoSession();
  const isDemo = email.trim().toLowerCase() === DEMO_EMAIL;
  // The demo account always opens on its example data, even after another account used this device.
  if (isDemo ? prev?.email.toLowerCase() !== DEMO_EMAIL : !prev && !hasDemoStore()) resetDemoStore(true);
  setDemoSession({ email: email.trim(), name });
  return { ok: true, needsSetup: !hasDemoProfile() };
}

export type SignUpResult = { ok: true; checkInbox: boolean } | Extract<AuthResult, { ok: false }>;

/** Remembers the new account's email (on this device only, never in the URL) so the log in form can fill it in. */
export const SIGNUP_EMAIL_KEY = "wp-signup-email";
function rememberSignup(email: string, name: string) {
  try {
    sessionStorage.setItem(SIGNUP_EMAIL_KEY, JSON.stringify({ email, name }));
  } catch {
    /* storage blocked: the person types it again */
  }
}
/** The account just created on this device, if any. */
export function recentSignup(): { email: string; name: string } | null {
  try {
    const raw = sessionStorage.getItem(SIGNUP_EMAIL_KEY);
    return raw ? (JSON.parse(raw) as { email: string; name: string }) : null;
  } catch {
    return null;
  }
}

/**
 * Creates the account but does not keep anyone signed in: sign up → log in → setup (D-41).
 * `checkInbox` is true while the email still has to be confirmed.
 */
export async function signUp(name: string, email: string, password: string): Promise<SignUpResult> {
  if (password.length < 8) return { ok: false, field: "password", message: "Use at least 8 characters." };
  if (hasSupabase) {
    try {
      const sb = supabaseBrowser();
      const { data, error } = await sb.auth.signUp({
        email: email.trim(),
        password,
        options: { data: { display_name: name.trim() }, emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) return authMessage(error, "signup");
      // With confirmation on, an existing address comes back with no identities instead of an error.
      if (data.user && data.user.identities?.length === 0) return authMessage({ code: "user_already_exists" }, "signup");
      rememberSignup(email.trim(), name.trim());
      if (!data.session) return { ok: true, checkInbox: true };
      // Confirmation is off in this project: Supabase signed the account in; log in comes next instead.
      await sb.auth.signOut({ scope: "local" });
      setDemoSession(null);
      return { ok: true, checkInbox: false };
    } catch {
      return NETWORK as Extract<AuthResult, { ok: false }>;
    }
  }
  await new Promise((r) => setTimeout(r, 300));
  if (email.trim().toLowerCase() === DEMO_EMAIL)
    return { ok: false, field: "email", message: "An account with this email exists. Log in instead." };
  // Fresh store with no profile, so the first log in opens setup.
  resetDemoStore(false);
  setDemoSession(null);
  rememberSignup(email.trim(), name.trim());
  return { ok: true, checkInbox: false };
}

/** With the real API, the profile row decides: GET /me answers 404 until setup is done. */
async function needsSetup(): Promise<boolean> {
  const { api, ApiError, isDemo } = await import("./api"); // lazy: ./api imports getToken from here
  if (isDemo) return !hasDemoProfile();
  try {
    await api.getMe();
    return false;
  } catch (e) {
    return e instanceof ApiError && e.status === 404;
  }
}

const RESET_PATH = "/reset-password";

/** Forgot password: always answers the same way, so the form never reveals whether an account exists. */
export async function requestPasswordReset(email: string): Promise<AuthResult> {
  if (!hasSupabase) return { ok: true, checkInbox: true };
  try {
    const { error } = await supabaseBrowser().auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/auth/callback?next=${RESET_PATH}`,
    });
    if (error && (error.status === 429 || error.code === "over_email_send_rate_limit")) return authMessage(error, "login");
    if (error && (!error.status || error.status >= 500)) return NETWORK;
    return { ok: true, checkInbox: true };
  } catch {
    return NETWORK;
  }
}

/** Sets the new password for the session the reset link opened. */
export async function updatePassword(password: string): Promise<AuthResult> {
  if (password.length < 8) return { ok: false, field: "password", message: "Use at least 8 characters." };
  if (!hasSupabase) return { ok: true, needsSetup: !hasDemoProfile() };
  try {
    const sb = supabaseBrowser();
    const { data: s } = await sb.auth.getUser();
    if (!s.user) return { ok: false, field: "form", message: "This reset link expired. Ask for a new one." };
    const { error } = await sb.auth.updateUser({ password });
    if (error?.code === "same_password") return { ok: false, field: "password", message: "Pick a password you haven't used here before." };
    if (error) return authMessage(error, "login");
    await syncSession();
    return { ok: true, needsSetup: await needsSetup() };
  } catch {
    return NETWORK;
  }
}

/** "Send a new one" for an expired or unconfirmed sign-up link. */
export async function resendConfirmation(email: string): Promise<AuthResult> {
  if (!hasSupabase) return { ok: true, checkInbox: true };
  try {
    const { error } = await supabaseBrowser().auth.resend({ type: "signup", email: email.trim(), options: { emailRedirectTo: `${window.location.origin}/auth/callback` } });
    return error ? authMessage(error, "signup") : { ok: true, checkInbox: true };
  } catch {
    return NETWORK;
  }
}

export async function signOut() {
  if (hasSupabase) {
    try {
      await supabaseBrowser().auth.signOut();
    } catch {
      /* still clear the local session */
    }
  }
  setDemoSession(null);
}

const DEMO_UNAVAILABLE: AuthResult = { ok: false, field: "form", message: "The demo account isn't available right now. Create your own account instead." };

/** Whether "Try the demo account" can work: the built-in demo login, or a demo account set up on the server. */
export async function demoAvailable(): Promise<boolean> {
  if (!hasSupabase) return true;
  try {
    const r = await fetch("/auth/demo");
    return r.ok && ((await r.json()) as { available?: boolean }).available === true;
  } catch {
    return false;
  }
}

/** Logs in to the shared demo account. With Supabase, the server signs in so the password never reaches the browser. */
export async function logInDemo(): Promise<AuthResult> {
  if (!hasSupabase) return logIn(DEMO_EMAIL, "demo");
  try {
    const r = await fetch("/auth/demo", { method: "POST" });
    if (!r.ok) return DEMO_UNAVAILABLE;
    const { data } = await supabaseBrowser().auth.getUser();
    if (!data.user?.email) return DEMO_UNAVAILABLE;
    const prev = getDemoSession();
    // It opens on the example profile and data, so it skips setup.
    if (!prev || prev.email.toLowerCase() !== data.user.email.toLowerCase()) resetDemoStore(true);
    setDemoSession({ email: data.user.email, name: "Demo student", shared: true });
    return { ok: true, needsSetup: await needsSetup() };
  } catch {
    return NETWORK;
  }
}

export type OAuthProvider = "google" | "facebook";

/** Providers switched on in the Supabase project, read from its public auth settings. */
export async function enabledProviders(): Promise<OAuthProvider[]> {
  if (!hasSupabase) return [];
  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_KEY } });
    if (!r.ok) return [];
    const ext = ((await r.json()) as { external?: Record<string, boolean> }).external ?? {};
    return (["google", "facebook"] as const).filter((p) => ext[p] === true);
  } catch {
    return [];
  }
}

/** Leaves for the provider's consent screen; on success it returns through /auth/callback to /home, which sends new accounts on to setup. */
export async function signInWithProvider(provider: OAuthProvider): Promise<Extract<AuthResult, { ok: false }> | null> {
  try {
    const { error } = await supabaseBrowser().auth.signInWithOAuth({
      provider,
      options: { redirectTo: `${window.location.origin}/auth/callback?next=/home` },
    });
    return error ? { ok: false, field: "form", message: "Couldn't open that sign-in. Try again or use your email." } : null;
  } catch {
    return NETWORK as Extract<AuthResult, { ok: false }>;
  }
}

/** Brings the local session in line with Supabase (after the email link, or a sign-out elsewhere). */
export async function syncSession() {
  if (!hasSupabase) return getDemoSession();
  try {
    const { data } = await supabaseBrowser().auth.getUser();
    const user = data.user;
    if (!user?.email) {
      setDemoSession(null);
      return null;
    }
    const s = getDemoSession();
    if (!s || s.email.toLowerCase() !== user.email.toLowerCase())
      mirror(user.email, ((user.user_metadata?.display_name ?? user.user_metadata?.full_name) as string | undefined) ?? user.email.split("@")[0]);
    return getDemoSession();
  } catch {
    // Offline: keep whatever session this device has.
    return getDemoSession();
  }
}

/** True while the shared demo account is signed in. */
export function isSharedDemoSession() {
  return getDemoSession()?.shared === true;
}

export function currentSession() {
  return getDemoSession();
}

export async function getToken(): Promise<string | null> {
  if (hasSupabase) {
    try {
      const { data } = await supabaseBrowser().auth.getSession();
      return data.session?.access_token ?? null;
    } catch {
      return null;
    }
  }
  return getDemoSession() ? "demo" : null;
}

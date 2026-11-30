import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { hasSupabase } from "@/lib/supabase/env";

// Server-only: the shared demo account's password never reaches the browser bundle.
const EMAIL = process.env.DEMO_ACCOUNT_EMAIL ?? "";
const PASSWORD = process.env.DEMO_ACCOUNT_PASSWORD ?? "";
const available = () => hasSupabase && EMAIL !== "" && PASSWORD !== "";

export function GET() {
  return NextResponse.json({ available: available() });
}

/** Signs in to the shared demo account; the session lands in the same cookies the browser client reads. */
export async function POST() {
  if (!available()) return NextResponse.json({ error: "demo_unavailable" }, { status: 404 });
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.signInWithPassword({ email: EMAIL, password: PASSWORD });
  if (error) return NextResponse.json({ error: "demo_unavailable" }, { status: 503 });
  return new NextResponse(null, { status: 204 });
}

"use client";

import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";

/** Link target in reminder emails (§ 14): records the open once, then shows the saved list. No tracking pixel. */
function OpenReminder() {
  const { id } = useParams<{ id: string }>();
  const t = useSearchParams().get("t") ?? "";
  const router = useRouter();
  useEffect(() => {
    const api = process.env.NEXT_PUBLIC_API_URL;
    const done = () => router.replace("/saved");
    if (!api || !id || !t) return done();
    fetch(`${api}/v1/reminders/${encodeURIComponent(id)}/opened?t=${encodeURIComponent(t)}`, { method: "POST" }).finally(done);
  }, [id, t, router]);
  return <p className="p-6 text-sm text-muted">Opening your saved deadlines…</p>;
}

export default function ReminderLinkPage() {
  return (
    <Suspense>
      <OpenReminder />
    </Suspense>
  );
}

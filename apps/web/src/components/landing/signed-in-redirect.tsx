"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { syncSession } from "@/lib/auth";

/** A signed-in visitor goes straight to Home, as `/` always did; everyone else stays on the landing page. */
export function SignedInRedirect() {
  const router = useRouter();
  useEffect(() => {
    let live = true;
    syncSession()
      .then((s) => {
        if (live && s) router.replace("/home");
      })
      .catch(() => {
        /* no session check possible: stay on the landing page */
      });
    return () => {
      live = false;
    };
  }, [router]);
  return null;
}

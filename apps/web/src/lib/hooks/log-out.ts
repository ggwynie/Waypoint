"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { signOut } from "@/lib/auth";

/** Log out from anywhere in the app: ends the session, drops cached data, opens log in. */
export function useLogOut() {
  const router = useRouter();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const logOut = async () => {
    setBusy(true);
    await signOut();
    qc.clear();
    router.replace("/login");
  };
  return { logOut, busy };
}

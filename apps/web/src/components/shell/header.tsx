"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { BellIcon, SearchIcon } from "@/components/ui/icons";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { Wordmark } from "@/components/ui/logo";
import { usePatchMe } from "@/lib/hooks/queries";

const TITLES: Record<string, string> = {
  "/home": "Dashboard",
  "/feed": "All opportunities",
  "/saved": "Saved",
  "/reminders": "Reminders",
  "/radius": "Radius & location",
  "/profile": "Profile",
  "/submit": "Submit a listing",
  "/admin": "Admin",
};

export function Header({ onHowFit, hasUnread }: { onHowFit: () => void; hasUnread: boolean }) {
  const path = usePathname();
  const router = useRouter();
  const params = useSearchParams();
  const patch = usePatchMe();
  const urlQ = path === "/feed" ? (params.get("q") ?? "") : "";
  const [q, setQ] = useState(urlQ);
  const [searchOpen, setSearchOpen] = useState(false);
  useEffect(() => setQ(urlQ), [urlQ]);

  useEffect(() => {
    if (q === urlQ) return;
    const t = setTimeout(() => {
      const next = new URLSearchParams(path === "/feed" ? params.toString() : "");
      if (q.trim()) next.set("q", q.trim());
      else next.delete("q");
      router.replace(`/feed${next.toString() ? `?${next}` : ""}`);
    }, 250);
    return () => clearTimeout(t);
  }, [q, urlQ, path, params, router]);

  // Below 760 px the header is one row of icon buttons; search opens as a full-width row when asked for.
  const iconBtn = "flex h-12 cursor-pointer items-center justify-center gap-2 rounded-btn border font-[inherit] text-sm font-semibold max-[760px]:h-10 max-[760px]:w-10 max-[760px]:px-0";
  return (
    <header className="glass flex flex-wrap items-center gap-4 rounded-[20px] px-5 py-4 max-[760px]:gap-2 max-[760px]:px-3 max-[760px]:py-2.5">
      <Wordmark />
      <div className="rounded-sm bg-chip px-3 py-1.5 text-[13px] font-semibold text-ink2 max-[760px]:hidden">{TITLES[path] ?? ""}</div>
      <span className="hidden flex-1 max-[760px]:block" />
      <button
        type="button"
        aria-label="Search opportunities"
        aria-expanded={searchOpen}
        onClick={() => setSearchOpen((v) => !v)}
        className={`${iconBtn} border-chip bg-inset text-ink min-[761px]:hidden`}
      >
        <SearchIcon size={18} />
      </button>
      <label
        className={`flex h-12 min-w-0 flex-[1_1_280px] items-center gap-2.5 rounded-btn border border-chip bg-inset px-3.5 text-muted max-[760px]:order-last max-[760px]:h-11 max-[760px]:basis-full ${searchOpen ? "" : "max-[760px]:hidden"}`}
      >
        <SearchIcon size={18} />
        <span className="sr-only">Search opportunities</span>
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search internships, seminars, calls for papers, competitions"
          autoFocus={searchOpen}
          className="h-11 min-w-0 flex-1 border-0 bg-transparent font-[inherit] text-base sm:text-[15px] text-ink outline-none max-[760px]:h-10"
        />
      </label>
      <button
        type="button"
        onClick={onHowFit}
        aria-label="How Fit is scored"
        className={`${iconBtn} px-3.5`}
        style={{ borderColor: "var(--line)", background: "var(--chip)", color: "var(--ink)" }}
      >
        <span aria-hidden="true" className="font-heading text-base font-bold min-[761px]:hidden">
          ?
        </span>
        <span className="max-[760px]:hidden">How Fit is scored</span>
      </button>
      <ThemeToggle compact onChange={(theme) => patch.mutate({ theme })} />
      <Link
        href="/reminders"
        aria-label={hasUnread ? "Notifications: open reminders, new reminders" : "Notifications: open reminders"}
        className="relative flex h-12 w-12 items-center justify-center rounded-btn border border-chip bg-inset text-ink max-[760px]:h-10 max-[760px]:w-10"
      >
        <BellIcon size={20} />
        {hasUnread && <span className="absolute top-2.5 right-2.5 h-[9px] w-[9px] rounded-full bg-danger max-[760px]:top-2 max-[760px]:right-2" aria-hidden="true" />}
      </Link>
    </header>
  );
}

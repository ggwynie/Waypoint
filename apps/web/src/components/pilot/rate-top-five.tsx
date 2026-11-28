"use client";

import { useState } from "react";
import type { FeedItem, Me } from "@/lib/api";
import { useRate } from "@/lib/hooks/queries";

const DAY = 86_400_000;
const storeKey = (email: string) => `wp-rated:${email.toLowerCase()}`;

function readRated(email: string): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(storeKey(email)) ?? "{}") as Record<string, boolean>;
  } catch {
    return {};
  }
}

/** Pilot measure "recommendation relevance": from day 3 of the pilot, rate the top five once (PRD § 9). */
export function RateTopFive({ me, items, now = Date.now() }: { me: Me; items: FeedItem[]; now?: number }) {
  const rate = useRate();
  const [rated, setRated] = useState<Record<string, boolean>>(() => (typeof window === "undefined" ? {} : readRated(me.email)));
  const top = items.slice(0, 5);
  if (!me.pilot || now - Date.parse(me.pilot.joined_at) < 2 * DAY || top.length === 0 || top.every((x) => x.id in rated)) return null;

  const answer = (x: FeedItem, rank: number, relevant: boolean) => {
    const next = { ...rated, [x.id]: relevant };
    setRated(next);
    try {
      localStorage.setItem(storeKey(me.email), JSON.stringify(next));
    } catch {
      /* storage blocked: the prompt may come back next visit */
    }
    rate.mutate({ id: x.id, rank, relevant });
  };

  const choice = "h-9 cursor-pointer rounded-sm border border-line bg-transparent px-3 font-[inherit] text-[13px] font-semibold text-ink";
  return (
    <section aria-labelledby="rate-top-five" className="flex flex-col gap-2.5 rounded-btn border border-line bg-chip p-4">
      <h2 id="rate-top-five" className="m-0 text-[15px] font-bold">
        Pilot: are your top five relevant to you?
      </h2>
      <ol className="m-0 flex list-none flex-col gap-2 p-0">
        {top.map((x, i) => (
          <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="min-w-0 flex-1">
              {i + 1}. {x.title}
            </span>
            {x.id in rated ? (
              <span className="text-[13px] text-muted">{rated[x.id] ? "Relevant" : "Not relevant"} · thanks</span>
            ) : (
              <span className="flex gap-2" role="group" aria-label={`Is “${x.title}” relevant?`}>
                <button type="button" onClick={() => answer(x, i + 1, true)} className={choice}>
                  Relevant
                </button>
                <button type="button" onClick={() => answer(x, i + 1, false)} className={choice}>
                  Not relevant
                </button>
              </span>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

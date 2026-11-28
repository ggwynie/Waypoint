"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Me } from "@/lib/api";
import { formatDay } from "@/lib/format";
import { usePilot } from "@/lib/hooks/queries";

const PILOT_END = "21 December 2026";

/** Profile → Pilot: join with its own consent (proposal § 6.5), then answer whether to keep the account. */
export function PilotSection({ me }: { me: Me }) {
  const { join, keep } = usePilot();
  const [agreed, setAgreed] = useState(false);
  const [tried, setTried] = useState(false);
  const pilot = me.pilot;

  return (
    <div className="flex flex-col gap-2.5 rounded-[16px] border border-line p-4">
      <h2 className="m-0 text-[15px] font-bold">Two-week pilot (8–21 Dec)</h2>
      {pilot ? (
        <>
          <p className="m-0 text-[13px] leading-[1.55] text-muted">
            You joined on {formatDay(pilot.joined_at)}. From day 3 the feed asks you to rate your top five, and we note when you first see each listing. Results are reported only as totals, never with names.
          </p>
          <label className="flex cursor-pointer items-start gap-3 text-[13px] leading-[1.55] text-ink2">
            <input
              type="checkbox"
              checked={pilot.keep_account}
              disabled={keep.isPending}
              onChange={(e) => keep.mutate(e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer"
              style={{ accentColor: "var(--cat-internship)" }}
            />
            <span>Keep my account after the pilot. If unticked, it is deleted within 30 days after {PILOT_END}.</span>
          </label>
        </>
      ) : (
        <>
          <p className="m-0 text-[13px] leading-[1.55] text-muted">Help us test Waypoint with 10–20 students. You use it as normal; we measure whether it helps you find opportunities earlier.</p>
          <label className="flex cursor-pointer items-start gap-3 text-[13px] leading-[1.55] text-ink2">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              aria-invalid={tried && !agreed}
              className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer"
              style={{ accentColor: "var(--cat-internship)" }}
            />
            <span>
              I agree that my relevance ratings and when I first see each listing are recorded for the pilot and reported only as totals without names. My account is deleted within 30 days after {PILOT_END} unless I choose to keep it.
            </span>
          </label>
          {tried && !agreed && (
            <div role="alert" className="text-[13px] text-warn">
              Tick the box to join the pilot.
            </div>
          )}
          <div>
            <Button
              loading={join.isPending}
              onClick={() => {
                setTried(true);
                if (agreed) join.mutate();
              }}
            >
              Join the pilot
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

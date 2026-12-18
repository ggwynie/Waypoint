"use client";

import { CategoryTile } from "@/components/feed/opportunity-card";
import { FitBreakdown } from "@/components/ui/fit-breakdown";
import { FitRing } from "@/components/ui/fit-ring";
import type { FeedItem } from "@/lib/api";
import { catColor } from "@/lib/categories";

/** Pick one of the example listings and read its Fit part by part. The bars grow once on load. */
export function FitExplorer({ items, selectedId, onSelect }: { items: FeedItem[]; selectedId: string; onSelect: (id: string) => void }) {
  const item = items.find((i) => i.id === selectedId) ?? items[0];
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="group" aria-label="Example listings">
        {items.map((i) => {
          const on = i.id === item.id;
          return (
            <button
              key={i.id}
              type="button"
              aria-pressed={on}
              onClick={() => onSelect(i.id)}
              className="lp-press flex min-h-11 cursor-pointer items-center gap-2 rounded-field border px-3 py-1.5 text-left font-[inherit] text-xs font-semibold text-ink"
              style={{ background: on ? "var(--selBg)" : "var(--card)", borderColor: on ? "var(--link)" : "var(--line2)" }}
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: catColor(i.category) }} aria-hidden="true" />
              <span className="min-w-0 flex-1 leading-tight">{i.title}</span>
              <span className="wp-num font-heading text-[15px] font-bold">{i.fit}</span>
            </button>
          );
        })}
      </div>
      <article className="glass lp-grow box-border flex min-w-0 flex-col gap-3 rounded-panel p-4" aria-live="polite">
        <div className="flex items-center gap-3">
          <CategoryTile item={item} size={44} />
          <div className="min-w-0 flex-1">
            <h2 className="m-0 text-base font-bold">{item.title}</h2>
            <p className="m-0 text-[13px] text-muted">{item.distance_km === null ? `${item.organizer} · online` : `${item.organizer} · ${item.distance_km} km from campus`}</p>
          </div>
          <FitRing fit={item.fit} category={item.category} size={56} />
        </div>
        <FitBreakdown parts={item.fit_parts} fit={item.fit} distanceKm={item.distance_km} daysLeft={item.days_left} origin="campus" />
      </article>
    </div>
  );
}

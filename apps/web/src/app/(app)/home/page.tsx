"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { MatchCard } from "@/components/feed/match-card";
import { CityMap3D } from "@/components/map/city-map-3d";
import { ButtonLink } from "@/components/ui/button";
import { RadiusControl } from "@/components/ui/form";
import { GlassPanel } from "@/components/ui/glass-panel";
import { EmptyState, ErrorState, LoadingBlock, Skeleton } from "@/components/ui/states";
import { isDemo, type Category, type DistanceOrigin, type FallbackMode, type FeedItem } from "@/lib/api";
import { CAT, CAT_ONE as ONE, catColor, catText } from "@/lib/categories";
import { nextReminder, useProfileView } from "@/lib/hooks/profile";
import { useFeed, usePatchMe, useReminders, useSaved, useToggleSave, useWaking } from "@/lib/hooks/queries";

const FALLBACK: Record<FallbackMode, string> = { online_first: "Online first", nearest_first: "Nearest first", radius_only: "Only within my radius" };

export default function HomePage() {
  const router = useRouter();
  const { me, majorName, district, originWord } = useProfileView();
  const feed = useFeed();
  const saved = useSaved();
  const reminders = useReminders();
  const patch = usePatchMe();
  const toggleSave = useToggleSave();
  const waking = useWaking(feed.isPending);
  const [sel, setSel] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Category[]>([]);
  const [tab, setTab] = useState<"map" | "online">("map");
  const [draft, setDraft] = useState<number | null>(null);

  // Radius changes save after a short pause, like on the Radius page; the feed re-ranks from the server.
  useEffect(() => {
    if (draft === null || !me || draft === me.radius_km) return;
    const t = setTimeout(() => patch.mutate({ radius_km: draft }, { onSettled: () => setDraft(null) }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  if (!me) return null;
  const R = draft ?? me.radius_km;
  const items = (feed.data ?? []).filter((x) => me.looking_for.includes(x.category));
  const shown = items.filter((x) => !hidden.includes(x.category));
  const onMap = shown.filter((x) => x.mode !== "online" && x.lat !== null && x.lng !== null);
  const online = shown.filter((x) => x.distance_km === null && x.eligible);
  const inside = onMap.filter((x) => x.in_radius && x.eligible);
  const other = onMap.length - inside.length;
  const top = shown.filter((x) => x.eligible && x.in_radius).slice(0, 4);
  // Nothing is selected on load so the map stays visible; a pin or a list row opens the card.
  const selectedId = sel;
  const explain = (item: FeedItem) => router.push(`/feed?open=${encodeURIComponent(item.id)}`);
  const setOrigin = (distance_origin: DistanceOrigin) => {
    if (distance_origin === me.distance_origin) return;
    if (distance_origin === "home" && !me.home_district_code) return router.push("/radius?origin=home");
    patch.mutate({ distance_origin });
  };
  const listed = [...onMap].sort((a, b) => Number(!a.in_radius || !a.eligible) - Number(!b.in_radius || !b.eligible) || b.fit - a.fit);

  return (
    <div className="flex flex-col gap-6">
      <GlassPanel variant="map" aria-label="Opportunity map" className="gap-5 p-6 max-[760px]:p-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-2">
            <div className="wp-num flex items-center gap-2 self-start rounded-pill border border-line2 bg-chip px-3 py-1.5 text-[13px] text-ink2">
              {majorName} · Semester {me.semester} · within {R} km of your {originWord}
            </div>
            {isDemo && (
              <div role="note" className="self-start rounded-sm px-2.5 py-1 text-xs font-semibold" style={{ background: "var(--warnBg)", color: "var(--warn)" }}>
                Demo data: listings and distances are examples, not real opportunities.
              </div>
            )}
            <h1 className="m-0 font-heading text-[34px] leading-[1.1] tracking-[-1px] max-[760px]:text-[28px]">What&apos;s open around you</h1>
            <p className="wp-num m-0 text-[15px] text-muted2">
              {feed.data ? `${inside.length} within ${R} km · ${online.length} online · ${other} farther or not eligible` : "Loading your map"}
            </p>
          </div>
          <div role="group" aria-label="Categories on the map" className="flex flex-wrap gap-2">
            {me.looking_for.map((c) => {
              const on = !hidden.includes(c);
              return (
                <button
                  key={c}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setHidden((h) => (on ? (me.looking_for.length - h.length > 1 ? [...h, c] : h) : h.filter((x) => x !== c)))}
                  className="flex h-10 cursor-pointer items-center gap-2 rounded-pill border px-4 font-[inherit] text-sm whitespace-nowrap text-ink"
                  style={{ borderColor: on ? catColor(c) : "var(--line)", background: on ? CAT[c].chipBg : "transparent", opacity: on ? 1 : 0.65 }}
                >
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: catColor(c) }} aria-hidden="true" />
                  {CAT[c].name}
                  <span className="wp-num text-muted">{feed.data ? items.filter((x) => x.category === c && x.eligible && x.in_radius).length : "–"}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-stretch gap-4">
          <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-2">
            {feed.isPending ? (
              <Skeleton className="h-[600px] max-[760px]:h-[460px]" />
            ) : feed.isError ? (
              <ErrorState text="Couldn't load opportunities." onRetry={() => feed.refetch()} retrying={feed.isFetching} />
            ) : (
              <CityMap3D
                items={shown}
                anchor={me.campus ?? me.origin ?? { lat: 0, lng: 0 }}
                origin={me.origin}
                campus={me.campus}
                originKind={originWord}
                homeLabel={district?.name}
                radiusKm={R}
                selectedId={selectedId}
                onSelect={(id) => setSel(id)}
                height={600}
                onWhy={explain}
                onToggleSave={(item) => toggleSave.mutate({ item, save: !item.is_saved })}
              />
            )}
            <div className="glass-float flex flex-wrap items-center gap-x-6 gap-y-2 rounded-card px-4 py-3 text-sm">
              <dl className="m-0 flex flex-wrap items-center gap-x-6 gap-y-2">
              {[
                { k: "Origin", v: originWord === "home" ? `Home${district ? `, ${district.name}` : ""}` : "Campus" },
                { k: "Radius", v: `${R} km` },
                { k: "Inside radius", v: feed.data ? `${inside.length} of ${onMap.length} on the map` : "–" },
                { k: "Online", v: feed.data ? `${online.length} no travel` : "–" },
                { k: "If nothing is near", v: FALLBACK[me.fallback_mode] },
              ].map((s) => (
                <div key={s.k} className="flex flex-col">
                  <dt className="text-[11px] font-bold tracking-[0.06em] text-faint uppercase">{s.k}</dt>
                  <dd className="wp-num m-0 font-bold">{s.v}</dd>
                </div>
              ))}
              </dl>
              <ButtonLink href="/radius" variant="link" className="!text-[13px]">
                Change on Radius
              </ButtonLink>
              <span className="ml-auto text-xs text-muted max-[760px]:ml-0">Schematic map. Distances are real; streets are illustrative.</span>
            </div>
          </div>

          <aside aria-label="Places on your map" className="glass-float box-border flex min-w-0 flex-[1_1_300px] flex-col overflow-hidden rounded-card">
            <div role="tablist" aria-label="Show" className="m-3 mb-0 grid grid-cols-2 gap-1 rounded-btn bg-chip p-1">
              {(["map", "online"] as const).map((t) => (
                <button
                  key={t}
                  role="tab"
                  type="button"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                  className="wp-num h-9 cursor-pointer rounded-sm border-0 font-[inherit] text-[13px] font-semibold text-ink"
                  style={{ background: tab === t ? "var(--hole)" : "transparent" }}
                >
                  {t === "map" ? `On the map (${onMap.length})` : `Online (${online.length})`}
                </button>
              ))}
            </div>
            <div role="tabpanel" className="flex max-h-[360px] min-h-[160px] flex-col gap-1.5 overflow-auto p-3">
              {feed.isPending ? (
                <LoadingBlock waking={waking} rows={3} label="Loading places" />
              ) : (tab === "map" ? listed : online).length === 0 ? (
                <p className="m-0 p-2 text-[13px] text-muted">{tab === "map" ? "No on-site places for the types you picked." : "No online items for the types you picked."}</p>
              ) : (
                (tab === "map" ? listed : online).map((x) => {
                  const grey = !x.in_radius || !x.eligible;
                  const meta = x.distance_km === null ? `Online · ${x.days_left} days left` : `${x.distance_km} km${x.in_radius ? "" : ", outside"} · ${x.days_left} days left${x.eligible ? "" : " · not eligible"}`;
                  return (
                    <button
                      key={x.id}
                      type="button"
                      aria-current={x.id === selectedId}
                      onClick={() => (x.distance_km === null ? explain(x) : setSel(x.id))}
                      className="flex w-full cursor-pointer items-center gap-3 rounded-btn border p-2.5 text-left font-[inherit] text-ink"
                      style={{ borderColor: x.id === selectedId ? catColor(x.category) : "transparent", background: x.id === selectedId ? CAT[x.category].chipBg : "transparent" }}
                    >
                      <span className="flex h-10 w-10 flex-none items-center justify-center rounded-field" style={{ background: grey ? "var(--chip)" : CAT[x.category].chipBg, color: grey ? "var(--map-grey)" : catColor(x.category) }}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d={CAT[x.category].icon} />
                        </svg>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{x.title}</span>
                        <span className="wp-num text-xs" style={{ color: x.days_left < 7 ? "var(--warn)" : "var(--muted)" }}>
                          {ONE[x.category]} · {meta}
                        </span>
                      </span>
                      <span className="wp-num font-heading text-lg font-bold" style={{ color: grey ? "var(--map-grey)" : catText(x.category) }} aria-label={`Fit ${x.fit}`}>
                        {x.fit}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
            <div className="mt-auto flex flex-col gap-3 border-t border-line p-4">
              <RadiusControl value={R} onChange={setDraft} />
              <div role="radiogroup" aria-label="Measure distance from" className="grid grid-cols-2 gap-1 rounded-btn bg-chip p-1">
                {(["home", "campus"] as const).map((o) => (
                  <button
                    key={o}
                    type="button"
                    role="radio"
                    aria-checked={me.distance_origin === o}
                    onClick={() => setOrigin(o)}
                    className="h-9 cursor-pointer rounded-sm border-0 font-[inherit] text-[13px] font-semibold text-ink"
                    style={{ background: me.distance_origin === o ? "var(--hole)" : "transparent" }}
                  >
                    {o === "home" ? "Home" : "Campus"}
                  </button>
                ))}
              </div>
              <p className="wp-num m-0 text-[13px] text-muted2" aria-live="polite">
                {!feed.data
                  ? "Checking what is near you…"
                  : inside.length
                    ? `${inside.length} ${inside.length === 1 ? "place" : "places"} within ${R} km of your ${originWord}. Farther or ineligible ones turn grey.`
                    : `Nothing within ${R} km. Online items and farther ones are below.`}
              </p>
            </div>
          </aside>
        </div>
      </GlassPanel>

      <div className="flex flex-wrap items-stretch gap-6">
        <GlassPanel as="section" aria-labelledby="top-h" className="min-w-0 flex-[999_1_560px] gap-4 p-6 max-[760px]:p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="top-h" className="m-0 font-heading text-[22px]">
                Top matches
              </h2>
              <div className="mt-1 text-[13px] text-muted">Eligible and within reach, sorted by Fit</div>
            </div>
            <ButtonLink href="/feed" variant="ghost">
              Open full feed
            </ButtonLink>
          </div>
          {feed.isPending ? (
            <LoadingBlock waking={waking} rows={2} label="Loading your best matches" />
          ) : feed.isError ? (
            <ErrorState text="Couldn't load opportunities." onRetry={() => feed.refetch()} retrying={feed.isFetching} />
          ) : top.length === 0 ? (
            <EmptyState title="Nothing matches" text="Widen your radius or pick more types." action={<ButtonLink href="/radius" variant="ghost">Adjust radius</ButtonLink>} />
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3.5 max-[760px]:grid-cols-1">
              {top.map((x, i) => (
                <MatchCard key={x.id} item={x} first={i === 0} onExplain={() => explain(x)} />
              ))}
            </div>
          )}
        </GlassPanel>

        <GlassPanel as="section" aria-labelledby="dl-h" className="min-w-0 flex-[1_1_320px] gap-3.5 p-6 max-[760px]:p-4">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="dl-h" className="m-0 font-heading text-[22px]">
              Upcoming deadlines
            </h2>
            <ButtonLink href="/saved" variant="link" className="shrink-0 whitespace-nowrap !text-[13px] !font-normal">
              Open saved
            </ButtonLink>
          </div>
          {saved.isPending ? (
            <Skeleton className="h-32" />
          ) : saved.isError ? (
            <ErrorState text="Couldn't load your saved deadlines." onRetry={() => saved.refetch()} retrying={saved.isFetching} />
          ) : saved.data.length === 0 ? (
            <EmptyState title="Nothing saved yet" text="Save an item to track its deadline here." action={<ButtonLink href="/feed" variant="ghost">Browse the feed</ButtonLink>} />
          ) : (
            <ol className="m-0 flex list-none flex-col p-0">
              {saved.data.slice(0, 4).map(({ opportunity: o }) => {
                const next = nextReminder(reminders.data, o.id);
                const urgent = o.days_left < 7;
                return (
                  <li key={o.id} className="flex gap-3 border-t border-line py-2.5">
                    <span
                      className={`wp-num flex h-12 w-12 flex-none flex-col items-center justify-center rounded-btn leading-none ${urgent ? "wp-pulse" : ""}`}
                      style={{ background: urgent ? "var(--warnBg)" : CAT[o.category].chipBg, color: urgent ? "var(--warn)" : catText(o.category) }}
                    >
                      <span className="font-heading text-lg font-bold">{o.days_left}</span>
                      <span className="text-[10px] font-semibold">days</span>
                    </span>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-sm font-semibold">{o.title}</span>
                      <span className="text-xs text-muted">{next !== "none left" ? `Next reminder ${next}` : "No reminders left"}</span>
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
          <div className="text-xs text-faint">Reminders go out 7, 3 and 1 days before. At most one email a day.</div>
        </GlassPanel>
      </div>
    </div>
  );
}

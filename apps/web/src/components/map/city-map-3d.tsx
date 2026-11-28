"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { TrustBadge } from "@/components/ui/badge";
import { FitRing } from "@/components/ui/fit-ring";
import { CloseIcon, HomeIcon, TargetIcon } from "@/components/ui/icons";
import type { Category, FeedItem } from "@/lib/api";
import { CAT, CAT_ONE as ONE, catText } from "@/lib/categories";
import { checkedAgo, formatDay } from "@/lib/format";
import { useTheme } from "@/lib/theme";
import { mapScale, toUnits, venueHeight, type KmPoint, type LatLng } from "./geometry";
import type { CityPalette, CityScene, Km, Project } from "./city-scene";

const CATS: Category[] = ["internship", "seminar", "call_for_papers", "competition"];
const LEGEND = [
  { label: "Internship", color: "var(--map-cat-internship)" },
  { label: "Seminar", color: "var(--map-cat-seminar)" },
  { label: "Call for papers", color: "var(--map-cat-call-for-papers)" },
  { label: "Competition", color: "var(--map-cat-competition)" },
  { label: "Outside radius or not eligible", color: "var(--map-grey)" },
];
const CITY_KEYS = [
  "grass", "grass-side", "soil", "soil-dark", "pad", "road", "lane", "water", "sand", "park", "tree-1", "tree-2", "tree-3", "trunk",
  "wall-1", "wall-2", "wall-3", "wall-4", "wall-5", "wall-6", "wall-7", "wall-8", "roof-1", "roof-2", "roof-3", "roof-4", "roof-5", "roof-6",
  "flat-roof", "ac", "fountain", "cloud", "fade", "window", "window-2", "glass", "lamp", "venue-wall", "venue-grey", "campus", "campus-tower",
  "flag", "pole", "home-wall", "sky-light", "ground-light", "sun",
] as const;

type Palette = { city: CityPalette; cat: Record<Category, string>; grey: string };

/** Reads the map colours from tokens.css for the current theme. */
function usePalette(): Palette | null {
  const { theme } = useTheme();
  const [p, setP] = useState<Palette | null>(null);
  useEffect(() => {
    const cs = getComputedStyle(document.documentElement);
    const v = (name: string) => cs.getPropertyValue(name).trim();
    const city = Object.fromEntries(CITY_KEYS.map((k) => [k, v(`--city-${k}`)])) as unknown as CityPalette;
    city.ring = v("--map-ring");
    city.route = v("--map-route");
    city.home = v("--map-home");
    const cat = Object.fromEntries(CATS.map((c) => [c, v(`--map-cat-${CAT[c].css}`)])) as Record<Category, string>;
    setP({ city, cat, grey: v("--map-grey") });
  }, [theme]);
  return p;
}

type Props = {
  items: FeedItem[];
  /** Fixed point the city is drawn around (campus, else origin). Distances use real coordinates. */
  anchor: LatLng;
  origin: LatLng | null;
  campus?: LatLng | null;
  originKind: "home" | "campus";
  homeLabel?: string;
  radiusKm: number;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  height: number;
  ringChip?: boolean;
  onWhy?: (item: FeedItem) => void;
  onToggleSave?: (item: FeedItem) => void;
  children?: ReactNode;
};

type Placed = { item: FeedItem; km: KmPoint; grey: boolean; h: number };

/** WebGL scene underneath; pins, labels and the card are HTML so they stay accessible. */
export function CityMap3D({ items, anchor, origin, campus, originKind, homeLabel, radiusKm, selectedId, onSelect, height, ringChip, onWhy, onToggleSave, children }: Props) {
  const { theme } = useTheme();
  const palette = usePalette();
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<CityScene | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  // Map units: 1 unit = `scale` km, so the ring fits for any radius from 1 to 100 km. Labels always show real km.
  const scale = mapScale(radiusKm);
  const radiusU = radiusKm / scale;
  const originKm: Km = useMemo(() => (origin ? toUnits(origin, anchor, scale) : { x: 0, z: 0 }), [origin, anchor, scale]);
  const campusKm = useMemo(() => (campus ? toUnits(campus, anchor, scale) : null), [campus, anchor, scale]);
  const homeKm = originKind === "home" && origin ? originKm : null;
  const placed: Placed[] = useMemo(
    () =>
      items
        .filter((x) => x.mode !== "online" && x.lat !== null && x.lng !== null)
        .map((item) => ({ item, km: toUnits({ lat: item.lat!, lng: item.lng! }, anchor, scale), grey: !item.in_radius || !item.eligible, h: venueHeight(item.fit) })),
    [items, anchor, scale],
  );
  const selected = placed.find((p) => p.item.id === selectedId) ?? null;

  // Create the scene (three.js loads only when a map is on screen).
  useEffect(() => {
    let off = false;
    setStatus("loading");
    import("./city-scene")
      .then((m) => {
        if (off || !canvas.current || !box.current) return;
        try {
          const s = m.createCityScene(canvas.current, box.current);
          s.onPick((id) => onSelectRef.current(id));
          scene.current = s;
          setStatus("ready");
        } catch {
          setStatus("error");
        }
      })
      .catch(() => !off && setStatus("error"));
    return () => {
      off = true;
      scene.current?.dispose();
      scene.current = null;
    };
  }, [attempt]);

  useEffect(() => {
    if (status !== "ready" || !palette || !scene.current) return;
    scene.current.update({
      palette: palette.city,
      dark: theme === "dark",
      origin: originKm,
      home: homeKm,
      campus: campusKm,
      radius: radiusU,
      selectedId,
      venues: placed.map((p) => ({ id: p.item.id, x: p.km.x, z: p.km.z, height: p.h, grey: p.grey, visible: true, color: palette.cat[p.item.category] })),
    });
  }, [status, palette, theme, originKm, homeKm, campusKm, radiusU, selectedId, placed]);

  // A new scale step redraws the city around the same origin; bring the whole ring back into view.
  const lastScale = useRef(scale);
  useEffect(() => {
    if (status === "ready" && lastScale.current !== scale) scene.current?.recenter();
    lastScale.current = scale;
  }, [scale, status]);

  // Overlays follow the scene every frame without React re-renders.
  const pinEls = useRef(new Map<string, HTMLElement>());
  const homeEl = useRef<HTMLDivElement>(null);
  const campusEl = useRef<HTMLDivElement>(null);
  const kmEl = useRef<HTMLDivElement>(null);
  const routeEl = useRef<HTMLDivElement>(null);
  const cardEl = useRef<HTMLDivElement>(null);
  const frame = useCallback(
    (project: Project, mid: { x: number; y: number; z: number } | null) => {
      // Place overlays by priority; a pin that would overlap is nudged up, then dimmed, and a text label is hidden.
      type Job = { el: HTMLElement; x: number; y: number; z: number; dy: number; pin: boolean; base: number };
      const jobs: Job[] = [];
      const order = [...placed].sort((a, b) => Number(b.item.id === selectedId) - Number(a.item.id === selectedId) || Number(a.grey) - Number(b.grey) || b.item.fit - a.item.fit);
      for (const p of order) {
        const el = pinEls.current.get(p.item.id);
        if (el) jobs.push({ el, x: p.km.x, y: p.h + 0.6, z: p.km.z, dy: 0, pin: true, base: p.grey ? 0.85 : 1 });
      }
      if (homeKm && homeEl.current) jobs.push({ el: homeEl.current, x: homeKm.x, y: 2.4, z: homeKm.z, dy: 0, pin: false, base: 1 });
      if (campusKm && campusEl.current) jobs.push({ el: campusEl.current, x: campusKm.x, y: 4, z: campusKm.z, dy: -10, pin: false, base: 1 });
      if (routeEl.current) {
        routeEl.current.hidden = !mid;
        if (mid) jobs.push({ el: routeEl.current, x: mid.x, y: mid.y + 0.4, z: mid.z, dy: 0, pin: false, base: 1 });
      }
      if (kmEl.current) jobs.push({ el: kmEl.current, x: originKm.x + radiusU * 0.7071, y: 0.2, z: originKm.z + radiusU * 0.7071, dy: 34, pin: false, base: 1 });
      const sized = jobs.map((j) => ({ ...j, w: j.el.offsetWidth, h: j.el.offsetHeight, at: project(j.x, j.y, j.z) }));
      const taken: { x: number; y: number; w: number; h: number }[] = [];
      const hits = (b: { x: number; y: number; w: number; h: number }) => taken.find((t) => b.x < t.x + t.w && t.x < b.x + b.w && b.y < t.y + t.h && t.y < b.y + b.h);
      for (const j of sized) {
        const [sx, sy] = j.at;
        let dy = j.dy;
        let box = { x: sx - j.w / 2 - 2, y: sy + dy - j.h - 2, w: j.w + 4, h: j.h + 4 };
        let clash = hits(box);
        for (let n = 0; j.pin && clash && n < 2; n++) {
          dy -= box.y + box.h - clash.y;
          box = { ...box, y: sy + dy - j.h - 2 };
          clash = hits(box);
        }
        j.el.style.transform = `translate(${sx.toFixed(1)}px, ${(sy + dy).toFixed(1)}px) translate(-50%, -100%)`;
        if (j.pin) j.el.style.opacity = String(clash ? 0.3 : j.base);
        else j.el.style.visibility = clash ? "hidden" : "";
        if (!clash) taken.push(box);
      }
      const card = cardEl.current;
      if (card && selected && box.current) {
        const W = box.current.clientWidth, H = box.current.clientHeight;
        const [sx, sy] = project(selected.km.x, selected.h + 0.6, selected.km.z);
        if (W < 700) {
          card.style.width = `${W - 24}px`;
          card.style.transform = `translate(12px, ${Math.max(12, H - card.offsetHeight - 12)}px)`;
        } else {
          card.style.width = "";
          let lx = sx + 40;
          if (lx + 300 > W - 12) lx = sx - 340;
          // Keep clear of the control column on the left and the legend along the bottom.
          lx = Math.max(72, Math.min(lx, W - 312));
          const ty = Math.max(60, Math.min(sy - 120, H - card.offsetHeight - 56));
          card.style.transform = `translate(${lx.toFixed(0)}px, ${ty.toFixed(0)}px)`;
        }
      }
    },
    [placed, homeKm, campusKm, originKm, radiusU, selected, selectedId],
  );
  useEffect(() => {
    if (status === "ready") scene.current?.onFrame(frame);
  }, [status, frame]);

  const pick = (id: string) => {
    onSelect(id);
    const p = placed.find((x) => x.item.id === id);
    if (p) scene.current?.flyTo(p.km);
  };
  const insideCount = placed.filter((p) => !p.grey).length;
  const ctl = "mc-ctl glass-float flex h-10 w-10 cursor-pointer items-center justify-center rounded-field font-[inherit] text-ink";
  const R = radiusKm;

  return (
    <div ref={box} className="relative flex-none overflow-hidden rounded-map border border-line" style={{ height, background: "var(--city-bg)", boxShadow: "var(--map-shadow)" }}>
      <canvas
        ref={canvas}
        tabIndex={0}
        className="mc-canvas absolute inset-0 block h-full w-full touch-none"
        aria-label="Miniature city map. Drag to move, right-drag or the turn buttons to rotate, scroll or plus and minus to zoom. Every place on the map is also in the list."
        onKeyDown={(e) => {
          if (e.key === "+" || e.key === "=") scene.current?.zoomBy(1.2);
          else if (e.key === "-") scene.current?.zoomBy(1 / 1.2);
          else if (e.key === "Escape") onSelect(null);
          else return;
          e.preventDefault();
        }}
      />

      {status === "loading" && (
        <div className="wp-skeleton absolute inset-0 z-[5] flex items-center justify-center" role="status">
          <span className="glass-float rounded-pill px-4 py-2 text-sm text-ink2">Building your map…</span>
        </div>
      )}
      {status === "error" && (
        <div className="absolute inset-0 z-[5] flex items-center justify-center p-6" role="alert">
          <div className="glass-float flex max-w-[360px] flex-col items-center gap-3 rounded-card px-5 py-4 text-center text-sm text-ink">
            <span>Couldn&apos;t draw the 3D map on this device. Every item is still in the list.</span>
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className="mc-ctl glass-float h-10 cursor-pointer rounded-btn px-4 font-[inherit] text-sm font-semibold text-link">
              Retry
            </button>
          </div>
        </div>
      )}

      {status === "ready" && (
        <>
          <div className="pointer-events-none absolute inset-0 z-[2]">
            {placed.map(({ item, grey }) => {
              const on = item.id === selectedId;
              const color = grey ? "var(--map-grey)" : `var(--map-cat-${CAT[item.category].css})`;
              const note = !item.in_radius ? ", outside your radius" : !item.eligible ? ", not eligible" : "";
              return (
                <button
                  key={item.id}
                  type="button"
                  ref={(el) => {
                    if (el) pinEls.current.set(item.id, el);
                    else pinEls.current.delete(item.id);
                  }}
                  onClick={() => pick(item.id)}
                  aria-pressed={on}
                  aria-label={`${item.title}, ${ONE[item.category]}, ${item.distance_km} km from ${originKind}${note}, Fit ${item.fit}`}
                  className="mc-pin pointer-events-auto absolute top-0 left-0 flex cursor-pointer flex-col items-center border-0 bg-transparent p-0"
                >
                  <span
                    className={`mc-pin-head block h-[52px] w-[52px] rounded-full p-1 ${item.days_left < 7 && !grey ? "wp-pulse" : ""}`}
                    style={{ background: `conic-gradient(${color} ${Math.round(item.fit * 3.6)}deg, var(--map-bubble-track) 0)`, boxShadow: on ? `0 0 0 3px var(--map-bubble-bg), 0 0 0 6px ${color}, var(--map-bubble-shadow)` : "var(--map-bubble-shadow)" }}
                  >
                    <span className="flex h-full w-full flex-col items-center justify-center rounded-full leading-none" style={{ background: "var(--map-bubble-bg)", color: "var(--map-bubble-ink)" }}>
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d={CAT[item.category].icon} />
                      </svg>
                      <span className="wp-num font-heading text-base font-bold">{item.fit}</span>
                    </span>
                  </span>
                  <span aria-hidden="true" className="-mt-0.5 h-0 w-0 border-x-[7px] border-t-[9px] border-x-transparent" style={{ borderTopColor: "var(--map-bubble-bg)" }} />
                </button>
              );
            })}
            {homeKm && (
              <div ref={homeEl} aria-hidden="true" className="absolute top-0 left-0 inline-flex items-center gap-1.5 rounded-sm border-2 px-2.5 py-1 text-xs font-bold whitespace-nowrap" style={{ background: "var(--map-label-bg)", color: "var(--map-label-ink)", borderColor: "var(--map-home)" }}>
                <HomeIcon size={14} style={{ color: "var(--map-home)" }} strokeWidth={2.4} />
                Home{homeLabel ? `, ${homeLabel}` : ""}
              </div>
            )}
            {campusKm && (
              <div
                ref={campusEl}
                aria-hidden="true"
                className="absolute top-0 left-0 rounded-sm px-2.5 py-1 text-xs font-bold whitespace-nowrap"
                style={originKind === "campus" ? { background: "var(--map-home)", color: "var(--map-campus-ink)" } : { background: "var(--map-campus-bg)", color: "var(--map-campus-ink)" }}
              >
                {originKind === "campus" ? "Campus (your origin)" : "Campus"}
              </div>
            )}
            <div ref={kmEl} aria-hidden="true" className="glass-float wp-num absolute top-0 left-0 rounded-sm px-2.5 py-1 text-[13px] font-bold whitespace-nowrap text-ink">
              {R} km
            </div>
            <div ref={routeEl} hidden aria-hidden="true" className="wp-num absolute top-0 left-0 rounded-sm px-2.5 py-1 text-xs font-bold whitespace-nowrap" style={{ background: "var(--map-tip-bg)", color: "var(--map-tip-ink)" }}>
              {selected?.item.distance_km} km
            </div>
          </div>

          {selected && (
            <MapCard
              key={selected.item.id}
              ref={cardEl}
              item={selected.item}
              origin={originKind}
              clamped={selected.km.clamped}
              onClose={() => onSelect(null)}
              onWhy={onWhy}
              onToggleSave={onToggleSave}
            />
          )}

          <div className="absolute top-1/2 left-3.5 z-[3] flex -translate-y-1/2 flex-col gap-2 max-[700px]:top-16 max-[700px]:right-3.5 max-[700px]:left-auto max-[700px]:translate-y-0">
            <button type="button" className={`${ctl} text-xl font-bold`} onClick={() => scene.current?.zoomBy(1.25)} aria-label="Zoom in">+</button>
            <button type="button" className={`${ctl} text-xl font-bold`} onClick={() => scene.current?.zoomBy(0.8)} aria-label="Zoom out">−</button>
            <button type="button" className={ctl} onClick={() => scene.current?.rotateBy(-Math.PI / 4)} aria-label="Turn left">
              <TurnIcon flip={false} />
            </button>
            <button type="button" className={ctl} onClick={() => scene.current?.rotateBy(Math.PI / 4)} aria-label="Turn right">
              <TurnIcon flip />
            </button>
            <button type="button" className={ctl} onClick={() => scene.current?.recenter()} aria-label="Recentre on your origin">
              <TargetIcon size={16} />
            </button>
          </div>
          <div className="pointer-events-none absolute bottom-3 left-3.5 z-[3] flex max-w-[calc(100%-28px)] flex-wrap items-center gap-x-3 gap-y-1 rounded-sm px-2.5 py-1.5 text-xs text-ink2 glass-float">
            {LEGEND.map((l) => (
              <span key={l.label} className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: l.color }} aria-hidden="true" />
                {l.label}
              </span>
            ))}
            <span className="wp-num font-semibold text-ink">1 block ≈ {9 * scale} km</span>
          </div>
          {ringChip && (
            <div className="glass-float wp-num absolute top-3.5 right-3.5 z-[3] rounded-pill px-3 py-1.5 text-[13px] text-soft">
              Ring = {R} km from {originKind}
            </div>
          )}
          {items.length > 0 && insideCount === 0 && (
            <div role="status" className="wp-num absolute top-3.5 left-1/2 z-[3] -translate-x-1/2 rounded-field px-3.5 py-2 text-[13px] font-semibold whitespace-nowrap max-[700px]:whitespace-normal" style={{ background: "var(--warnBg)", color: "var(--warn)" }}>
              Nothing within {R} km. Online items and farther ones are below.
            </div>
          )}
        </>
      )}
      {children}
    </div>
  );
}

function TurnIcon({ flip }: { flip: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true" style={flip ? { transform: "scaleX(-1)" } : undefined}>
      <path d="M4 12a8 8 0 1 0 3-6.2 M4 4v4h4" />
    </svg>
  );
}

type CardProps = { item: FeedItem; origin: string; clamped: boolean; onClose: () => void; onWhy?: (item: FeedItem) => void; onToggleSave?: (item: FeedItem) => void; ref: React.Ref<HTMLDivElement> };

/** Floating card for the selected place; it follows its pin (a bottom sheet below 700 px). */
function MapCard({ item, origin, clamped, onClose, onWhy, onToggleSave, ref }: CardProps) {
  const color = `var(--map-cat-${CAT[item.category].css})`;
  const style: CSSProperties = { borderColor: item.eligible && item.in_radius ? color : "var(--map-grey)" };
  return (
    <div
      ref={ref}
      role="group"
      aria-label={`${item.title}, selected on the map`}
      className="mc-card-in glass-float absolute top-0 left-0 z-[4] box-border flex max-h-[62%] w-[300px] flex-col gap-2.5 overflow-auto rounded-card border-[1.5px] px-4 pt-3.5 pb-4 text-ink"
      style={style}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11px] font-bold tracking-[0.06em] uppercase" style={{ color: catText(item.category) }}>
          {ONE[item.category]} · {item.organizer}
        </span>
        <button type="button" onClick={onClose} aria-label="Close" className="mc-ctl -mt-1 -mr-1.5 flex h-8 w-8 flex-none cursor-pointer items-center justify-center rounded-xs border-0 bg-transparent text-muted">
          <CloseIcon size={16} />
        </button>
      </div>
      <h3 className="m-0 text-base leading-snug">{item.title}</h3>
      <div className="flex items-center gap-3">
        <FitRing fit={item.fit} category={item.category} size={48} />
        <div className="flex flex-col gap-0.5 text-[13px]">
          <b className="wp-num">
            {item.distance_km} km from {origin}
            {item.in_radius ? "" : ", outside your radius"}
            {clamped ? " (beyond the map edge)" : ""}
          </b>
          <span className="wp-num font-semibold" style={{ color: item.days_left < 7 ? "var(--warn)" : "var(--muted)" }}>
            {item.days_left} days left
          </span>
        </div>
      </div>
      <p className="m-0 text-[13px] text-muted2">{item.why}</p>
      {item.block_reason && (
        <p className="m-0 rounded-sm px-2.5 py-1.5 text-xs font-semibold" style={{ background: "var(--warnBg)", color: "var(--warn)" }}>
          {item.block_reason}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <TrustBadge level={item.trust_level} />
        <span className="text-xs text-muted">{checkedAgo(item.last_verified_at)}</span>
      </div>
      <details className="group rounded-sm border border-line px-2.5 py-1.5 text-[13px]">
        <summary className="cursor-pointer font-semibold text-ink2">Details</summary>
        <dl className="m-0 mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
          <dt className="text-muted">Location</dt>
          <dd className="m-0">{item.venue_text ?? "Venue not stated"}</dd>
          <dt className="text-muted">Requirements</dt>
          <dd className="m-0">{item.requirements ?? "Requirements not stated on the source page"}</dd>
          <dt className="text-muted">Fee</dt>
          <dd className="m-0">{item.fee ?? "Fee not stated"}</dd>
          <dt className="text-muted">Deadline</dt>
          <dd className="wp-num m-0">{formatDay(item.registration_deadline)}</dd>
        </dl>
        {/^https?:\/\//.test(item.primary_source_url) && (
          <a href={item.primary_source_url} target="_blank" rel="noopener noreferrer nofollow" className="mt-2 inline-block font-semibold text-link">
            View original on {item.source_host}
          </a>
        )}
      </details>
      {(onWhy || onToggleSave) && (
        <div className="flex gap-2">
          {onWhy && (
            <button type="button" onClick={() => onWhy(item)} className="mc-ctl h-10 flex-none cursor-pointer rounded-btn border border-line bg-transparent px-3 font-[inherit] text-[13px] font-semibold text-link">
              Why {item.fit}?
            </button>
          )}
          {onToggleSave && (
            <button
              type="button"
              aria-pressed={item.is_saved}
              onClick={() => onToggleSave(item)}
              className="h-10 min-w-0 flex-1 cursor-pointer rounded-btn border px-2 font-[inherit] text-[13px] font-semibold whitespace-nowrap"
              style={{ borderColor: color, background: item.is_saved ? "transparent" : color, color: item.is_saved ? catText(item.category) : `var(--cat-${CAT[item.category].css}-ink)` }}
            >
              {item.is_saved ? "✓ Saved · reminders on" : "Save + remind me"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

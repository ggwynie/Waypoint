"use client";

import { useEffect, useRef, useState } from "react";

type Mood = "idle" | "look" | "shy" | "peek" | "oops";

/** What the person is doing in the form decides where the mascot looks. */
function readMood(): Mood {
  const a = document.activeElement as HTMLElement | null;
  const field = a instanceof HTMLInputElement ? a : a?.tagName === "BUTTON" ? a.closest("label")?.querySelector("input") : null;
  if (field && field.autocomplete.endsWith("password")) return field.type === "password" ? "shy" : "peek";
  if (document.querySelector('main [role="alert"]')) return "oops";
  if (a?.matches("main input, main textarea, main select")) return "look";
  return "idle";
}

function useMood() {
  const [mood, setMood] = useState<Mood>("idle");
  useEffect(() => {
    const update = () => setMood(readMood());
    const later = () => requestAnimationFrame(update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", later);
    document.addEventListener("click", later);
    const main = document.querySelector("main");
    const mo = new MutationObserver(later);
    if (main) mo.observe(main, { subtree: true, childList: true, attributes: true, attributeFilter: ["type", "aria-invalid"] });
    update();
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", later);
      document.removeEventListener("click", later);
      mo.disconnect();
    };
  }, []);
  return mood;
}

const MAX = 16;

function Eye({ cx, cy, r, closed }: { cx: number; cy: number; r: number; closed: boolean }) {
  return (
    <g>
      <g className="wp-eye" style={closed ? { transform: "scaleY(0)", animation: "none" } : undefined}>
        <circle cx={cx} cy={cy} r={r} fill="var(--art-eye)" />
        <g className="wp-pupil">
          <circle cx={cx + 4} cy={cy + 3} r={r * 0.52} fill="var(--art-ink)" />
          <circle cx={cx - 3} cy={cy - 6} r={r * 0.17} fill="var(--art-eye)" />
        </g>
      </g>
      <path
        d={`M${cx - r * 0.7} ${cy}Q${cx} ${cy + r * 0.55} ${cx + r * 0.7} ${cy}`}
        fill="none"
        stroke="var(--art-ink)"
        strokeWidth={8}
        strokeLinecap="round"
        style={{ opacity: closed ? 1 : 0, transition: "opacity 150ms" }}
      />
    </g>
  );
}

/** A round blob peeking up into the panel. Its pupils follow the pointer while the form is idle and turn to the form when it is in use. */
function Blob({ mood, below }: { mood: Mood; below: boolean }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const look = (x: number, y: number) => {
      el.style.setProperty("--gx", x.toFixed(1));
      el.style.setProperty("--gy", y.toFixed(1));
    };
    // The form is to the right of the panel on wide screens and below the band otherwise.
    if (mood === "look" || mood === "peek") return below ? look(2, MAX) : look(MAX, 4);
    if (mood === "oops") return look(2, 10);
    look(0, 0);
    if (mood !== "idle" || !matchMedia("(pointer: fine)").matches || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width * 0.52);
        const dy = e.clientY - (r.top + r.height * 0.6);
        const d = Math.hypot(dx, dy) || 1;
        const k = Math.min(1, d / 320) * MAX;
        look((dx / d) * k, (dy / d) * k);
      });
    };
    window.addEventListener("pointermove", onMove);
    return () => {
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(raf);
    };
  }, [mood, below]);

  const oops = mood === "oops";
  return (
    <svg ref={ref} viewBox="0 0 400 300" className="block h-auto w-full overflow-visible">
      <g stroke="var(--art-mark)" strokeWidth={9} strokeLinecap="round">
        <path d="M318 74L330 40" />
        <path d="M342 92L368 70" />
        <path d="M352 120L382 114" />
      </g>
      <circle cx={200} cy={318} r={236} fill="var(--art-blob)" />
      <path className="wp-brow" d="M118 112Q140 96 164 104" style={{ transform: oops ? "rotate(-16deg)" : undefined }} />
      <path className="wp-brow" d="M258 112Q284 110 298 132" style={{ transform: oops ? "rotate(18deg)" : undefined }} />
      <Eye cx={150} cy={176} r={46} closed={mood === "shy" || mood === "peek"} />
      <Eye cx={262} cy={192} r={50} closed={mood === "shy"} />
      {oops && <path d="M188 256Q207 242 226 256" fill="none" stroke="var(--art-ink)" strokeWidth={7} strokeLinecap="round" />}
    </svg>
  );
}

/** Decorative art for the auth forms: a full-height panel beside them from 1024 px, a short band above them below that. */
export function AuthArt({ band = false }: { band?: boolean }) {
  const mood = useMood();
  if (band)
    return (
      <div aria-hidden="true" className="relative h-[176px] overflow-hidden rounded-panel border border-line2 [background:var(--art-panel)] shadow-[var(--hilite)] md:h-[220px]">
        <span className="absolute -top-16 -right-14 aspect-square w-[55%] max-w-[260px] rounded-full bg-[var(--art-cloud)]" />
        <div className="absolute -bottom-[18px] left-1/2 w-[240px] -translate-x-1/2 md:-bottom-[23px] md:w-[300px]">
          <div className="wp-pop">
            <Blob mood={mood} below />
          </div>
        </div>
      </div>
    );
  return (
    <div aria-hidden="true" className="relative h-full overflow-hidden rounded-panel border border-line2 [background:var(--art-panel)] shadow-[var(--hilite)]">
      <span className="absolute -top-[18%] -right-[30%] aspect-square w-[80%] rounded-full bg-[var(--art-cloud)]" />
      <span className="absolute top-[30%] -left-[22%] aspect-square w-[46%] rounded-full bg-[var(--art-cloud-2)]" />
      <div className="absolute -bottom-[2%] -left-[6%] w-[104%]">
        <div className="wp-pop">
          <div className="wp-bob">
            <Blob mood={mood} below={false} />
          </div>
        </div>
      </div>
    </div>
  );
}

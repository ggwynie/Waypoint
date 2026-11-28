"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, Select, TextArea } from "@/components/ui/form";
import { GlassPanel } from "@/components/ui/glass-panel";
import { ErrorState, Skeleton } from "@/components/ui/states";
import { ApiError, CATEGORIES, type Category, type OpportunityMode, type Submission } from "@/lib/api";
import { CAT } from "@/lib/categories";
import { formatDay } from "@/lib/format";
import { useMySubmissions, useRefData, useSubmitListing } from "@/lib/hooks/queries";

type Form = {
  title: string;
  category: Category;
  organizer: string;
  url: string;
  deadline: string;
  mode: OpportunityMode;
  city: string;
  district: string;
  requirements: string;
  fee: string;
  description: string;
};
type Errors = Partial<Record<"title" | "organizer" | "source_url" | "registration_deadline" | "district_code", string>>;
type Result = { kind: "sent" } | { kind: "duplicate"; title: string } | { kind: "limit" } | { kind: "failed"; message: string };

const EMPTY: Form = { title: "", category: "competition", organizer: "", url: "", deadline: "", mode: "online", city: "", district: "", requirements: "", fee: "", description: "" };
const CATEGORY_NAMES: Record<Category, string> = { internship: "Internship", seminar: "Seminar", call_for_papers: "Call for papers", competition: "Competition" };
const MODES: { value: OpportunityMode; label: string }[] = [
  { value: "online", label: "Online" },
  { value: "onsite", label: "On site" },
  { value: "hybrid", label: "Hybrid" },
];

/** Tomorrow in Asia/Jakarta as YYYY-MM-DD: the earliest deadline we accept. */
function tomorrowWib() {
  return new Date(Date.now() + 7 * 3600_000 + 86_400_000).toISOString().slice(0, 10);
}

function validate(f: Form): Errors {
  const e: Errors = {};
  if (f.title.trim().length < 3) e.title = "Enter the title as the organizer writes it.";
  if (!f.organizer.trim()) e.organizer = "Enter who organizes it.";
  if (!/^https?:\/\/[^\s.]+\.[^\s]+$/.test(f.url.trim())) e.source_url = "Paste the link to the original page, starting with https://";
  if (!f.deadline) e.registration_deadline = "Pick the registration deadline.";
  else if (f.deadline < tomorrowWib()) e.registration_deadline = "This deadline has passed. We only list open opportunities.";
  return e;
}

const STATUS: Record<Submission["status"], { label: string; bg: string; ink: string }> = {
  pending: { label: "Waiting for review", bg: "var(--infoBg)", ink: "var(--soft)" },
  approved: { label: "Published", bg: "var(--okBg)", ink: "var(--ok)" },
  rejected: { label: "Not published", bg: "var(--warnBg)", ink: "var(--warn)" },
};

export default function SubmitPage() {
  const { districts } = useRefData();
  const mine = useMySubmissions();
  const submit = useSubmitListing();
  const [f, setF] = useState<Form>(EMPTY);
  const [tried, setTried] = useState(false);
  const [serverErrors, setServerErrors] = useState<Errors>({});
  const [result, setResult] = useState<Result | null>(null);

  const allDistricts = districts.data ?? [];
  const cities = [...new Set(allDistricts.map((d) => d.city_name))];
  const city = f.city || cities[0] || "";
  const inCity = allDistricts.filter((d) => d.city_name === city);
  const district = f.district && inCity.some((d) => d.code === f.district) ? f.district : (inCity[0]?.code ?? "");
  const onsite = f.mode !== "online";
  const errors: Errors = { ...(tried ? validate(f) : {}), ...serverErrors };

  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setF((cur) => ({ ...cur, [k]: v }));
    setServerErrors({});
    setResult(null);
  };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (Object.keys(validate(f)).length) return setResult(null);
    try {
      await submit.mutateAsync({
        title: f.title.trim(),
        category: f.category,
        organizer: f.organizer.trim(),
        source_url: f.url.trim(),
        registration_deadline: f.deadline,
        mode: f.mode,
        district_code: onsite ? district || null : null,
        requirements: f.requirements.trim() || null,
        fee: f.fee.trim() || null,
        summary: f.description.trim() || null,
      });
      setF(EMPTY);
      setTried(false);
      setResult({ kind: "sent" });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const title = (err.details[0] as { title?: string } | undefined)?.title ?? f.title.trim();
        return setResult({ kind: "duplicate", title });
      }
      if (err instanceof ApiError && err.status === 429) return setResult({ kind: "limit" });
      if (err instanceof ApiError && err.status === 422) {
        const fe: Errors = {};
        for (const d of err.details as { field?: keyof Errors; message?: string }[]) if (d.field && d.message) fe[d.field] = d.message;
        return setServerErrors(fe);
      }
      setResult({ kind: "failed", message: err instanceof ApiError && err.status ? err.message : "Couldn't reach the server. Try again." });
    }
  }

  return (
    <div className="flex flex-wrap items-start gap-6">
      <GlassPanel aria-label="Submit a listing" className="flex-[999_1_560px] gap-4 p-7 max-[760px]:p-4">
        <div>
          <h1 className="m-0 font-heading text-[34px] tracking-[-1px]">Submit a listing</h1>
          <div className="mt-1.5 text-sm text-muted2">
            Saw an internship, seminar, call for papers or competition on Instagram, WhatsApp or a poster? Send its link. An admin checks it against the source before anyone sees it.
          </div>
        </div>

        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-3.5">
            <Field label="Title" description="As the organizer writes it" value={f.title} onChange={(e) => set("title", e.target.value)} error={errors.title} />
          </div>
          <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
            <Select
              label="Category"
              value={f.category}
              onChange={(e) => set("category", e.target.value as Category)}
              options={CATEGORIES.map((c) => ({ value: c, label: CATEGORY_NAMES[c] }))}
            />
            <div className="flex flex-col gap-3.5">
              <Field label="Organizer" value={f.organizer} onChange={(e) => set("organizer", e.target.value)} error={errors.organizer} />
            </div>
          </div>
          <div className="flex flex-col gap-3.5">
            <Field label="Link to the original page" description="The organizer page, not a screenshot" type="url" placeholder="https://" value={f.url} onChange={(e) => set("url", e.target.value)} error={errors.source_url} />
          </div>
          <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
            <div className="flex flex-col gap-3.5">
              <Field label="Registration deadline" type="date" min={tomorrowWib()} value={f.deadline} onChange={(e) => set("deadline", e.target.value)} error={errors.registration_deadline} />
            </div>
            <Select label="Mode" value={f.mode} onChange={(e) => set("mode", e.target.value as OpportunityMode)} options={MODES} />
          </div>
          {onsite && (
            <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
              <Select label="City or regency" value={city} onChange={(e) => setF((cur) => ({ ...cur, city: e.target.value, district: "" }))} options={cities.map((c) => ({ value: c, label: c }))} />
              <Select label="District (kecamatan)" value={district} onChange={(e) => set("district", e.target.value)} options={inCity.map((d) => ({ value: d.code, label: d.name }))} />
            </div>
          )}
          {errors.district_code && (
            <div role="alert" className="text-[13px] text-warn">
              {errors.district_code}
            </div>
          )}
          <TextArea label="Requirements" description="Who can join and what they need. Leave empty if the source does not say." value={f.requirements} onChange={(e) => set("requirements", e.target.value)} />
          <div className="flex flex-col gap-3.5">
            <Field label="Fee" description="Optional. For example “Free” or “Rp50,000 per team”" value={f.fee} onChange={(e) => set("fee", e.target.value)} />
          </div>
          <TextArea label="Short description" description="Optional, in your own words" value={f.description} onChange={(e) => set("description", e.target.value)} />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" variant="primary" size="lg" loading={submit.isPending}>
              Send for review
            </Button>
            <span className="text-[13px] text-muted">Up to 5 submissions a day.</span>
          </div>
        </form>

        {result?.kind === "sent" && (
          <div role="status" className="rounded-btn border bg-inset p-3.5 text-sm text-ink2" style={{ borderColor: "var(--ok)" }}>
            Sent for review. You&apos;ll see it in the feed if an admin approves it, and its status is listed on the right.
          </div>
        )}
        {result?.kind === "duplicate" && (
          <div role="status" className="flex flex-wrap items-center gap-3 rounded-btn border bg-inset p-3.5 text-sm text-ink2" style={{ borderColor: "var(--cat-competition-text)" }}>
            <span className="flex-[1_1_260px]">“{result.title}” is already listed or waiting for review, so we didn&apos;t send it again.</span>
            <Link href={`/feed?q=${encodeURIComponent(result.title)}`} className="flex h-10 items-center rounded-field border border-line px-3.5 text-sm font-semibold text-ink no-underline">
              View it
            </Link>
          </div>
        )}
        {(result?.kind === "limit" || result?.kind === "failed") && (
          <div role="alert" className="rounded-btn border bg-inset p-3.5 text-sm text-warn" style={{ borderColor: "var(--warn)" }}>
            {result.kind === "limit" ? "You've sent 5 today. Try again tomorrow." : result.message}
          </div>
        )}
      </GlassPanel>

      <GlassPanel as="aside" aria-label="Your submissions" className="flex-[1_1_340px] gap-3.5 p-6 max-[760px]:p-4">
        <h2 className="m-0 font-heading text-[22px] tracking-[-0.5px]">Your submissions</h2>
        {mine.isPending ? (
          <Skeleton className="h-20" />
        ) : mine.isError ? (
          <ErrorState text="Couldn't load your submissions." onRetry={() => mine.refetch()} retrying={mine.isFetching} />
        ) : mine.data.length === 0 ? (
          <div className="text-[13px] text-muted">Nothing sent yet. What you submit shows up here with its review status.</div>
        ) : (
          mine.data.map((m) => (
            <div key={m.id} className="inset flex flex-col gap-1.5 rounded-btn p-3.5">
              <div className="flex items-start justify-between gap-2.5">
                <span className="text-sm font-semibold">{m.title}</span>
                <span className="shrink-0 rounded-xs px-2 py-[3px] text-xs" style={{ background: STATUS[m.status].bg, color: STATUS[m.status].ink }}>
                  {STATUS[m.status].label}
                </span>
              </div>
              <div className="text-xs text-muted">
                {CATEGORY_NAMES[m.category]} · closes {formatDay(m.registration_deadline)}
              </div>
              {m.status !== "pending" && (
                <div className="text-xs text-ink2">{m.status === "rejected" ? `Reason: ${m.review_reason}` : `Now in the feed as ${CAT[m.category] && "Reviewed by admin"}.`}</div>
              )}
            </div>
          ))
        )}
        <p className="m-0 text-[13px] leading-[1.55] text-muted">
          We don&apos;t read Instagram or WhatsApp ourselves. Submissions are how those listings reach Waypoint, and they publish as “Reviewed by admin”.
        </p>
      </GlassPanel>
    </div>
  );
}

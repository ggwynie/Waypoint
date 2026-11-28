"use client";

import { useState, type ReactNode } from "react";
import { TrustBadge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Select, TextArea } from "@/components/ui/form";
import { GlassPanel } from "@/components/ui/glass-panel";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/states";
import { ApiError, type QueueItem, type QueueReason, type SourceRow } from "@/lib/api";
import Link from "next/link";
import { LockIcon } from "@/components/ui/icons";
import { CAT_ONE, catText } from "@/lib/categories";
import { deadlineMismatch } from "@/lib/dates";
import { checkedAgo, formatDay } from "@/lib/format";
import { useAdminQueue, useAdminSources, useDecide, useMe, useSetSourceStatus } from "@/lib/hooks/queries";
import { useToast } from "@/lib/toast";

const REASON_LABEL: Record<QueueReason, string> = {
  single_source: "Only one source",
  requirements_missing: "Requirements missing",
  l2_failed: "Evidence not found on the page",
  possible_duplicate: "Possible duplicate",
  student_submission: "Student submission",
};
const REJECT_REASONS = ["Not a real opportunity", "Already listed", "Deadline wrong or passed", "Outside Waypoint's scope", "Source can't be trusted", "Other"];
const STATUS_STYLE: Record<SourceRow["status"], { bg: string; ink: string; label: string }> = {
  ok: { bg: "var(--okBg)", ink: "var(--ok)", label: "OK" },
  degraded: { bg: "var(--warnBg)", ink: "var(--warn)", label: "Degraded" },
  blocked: { bg: "transparent", ink: "var(--warn)", label: "Blocked" },
  disabled: { bg: "var(--track)", ink: "var(--ink2)", label: "Disabled" },
};

export default function AdminPage() {
  const me = useMe();
  const [tab, setTab] = useState<"queue" | "sources">("queue");
  if (!me.data) return <Skeleton className="h-[360px]" />;
  // Same answer as an unknown page: no hint that the route exists (§ 11 Admin queue).
  if (!me.data.is_admin)
    return <EmptyState title="Page not found" text="This page doesn't exist." action={<ButtonLink href="/home" variant="ghost">Go to Home</ButtonLink>} />;

  return (
    <div className="flex flex-col gap-6">
      <GlassPanel className="!flex-row flex-wrap items-end justify-between gap-4 p-7 max-[760px]:p-4">
        <div>
          <h1 className="m-0 font-heading text-[34px] tracking-[-1px]">Admin</h1>
          <p className="m-0 mt-1 text-sm text-muted2">Review listings before students see them, and keep an eye on the sources.</p>
        </div>
        <div role="tablist" aria-label="Admin sections" className="grid grid-cols-2 gap-1 rounded-btn bg-chip p-1">
          {(["queue", "sources"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className="h-10 cursor-pointer rounded-sm border-0 px-4 font-[inherit] text-sm font-semibold text-ink"
              style={{ background: tab === t ? "var(--hole)" : "transparent" }}
            >
              {t === "queue" ? "Review queue" : "Sources"}
            </button>
          ))}
        </div>
      </GlassPanel>
      {tab === "queue" ? <Queue /> : <Sources />}
    </div>
  );
}

function Queue() {
  const q = useAdminQueue();
  if (q.isPending) return <Skeleton className="h-[360px]" />;
  if (q.isError) return <ErrorState text="Couldn't load the review queue." onRetry={() => q.refetch()} retrying={q.isFetching} />;
  if (q.data.length === 0) return <EmptyState title="Queue is clear" text="Nothing waits for review. New single-source listings and student submissions show up here." />;
  return (
    <div className="flex flex-col gap-4">
      <div className="wp-num text-sm text-muted2">
        {q.data.length} waiting · closest deadline first
      </div>
      {[...q.data]
        .sort((a, b) => a.days_left - b.days_left)
        .map((item) => (
          <QueueCard key={`${item.kind}-${item.id}`} item={item} />
        ))}
    </div>
  );
}

/** Excerpt as plain text with each evidence quote wrapped in <mark> (never HTML from the source). */
function Highlighted({ text, quotes }: { text: string; quotes: string[] }) {
  const parts: ReactNode[] = [];
  const lower = text.toLowerCase();
  const hits = quotes
    .filter((q) => q.trim())
    .map((q) => ({ at: lower.indexOf(q.toLowerCase()), len: q.length }))
    .filter((h) => h.at >= 0)
    .sort((a, b) => a.at - b.at);
  let i = 0;
  for (const h of hits) {
    if (h.at < i) continue;
    parts.push(text.slice(i, h.at));
    parts.push(
      <mark key={h.at} className="rounded-xs px-0.5 text-ink" style={{ background: "var(--gold-tint)", boxShadow: "inset 0 -2px 0 var(--gold-line)" }}>
        {text.slice(h.at, h.at + h.len)}
      </mark>,
    );
    i = h.at + h.len;
  }
  parts.push(text.slice(i));
  return <>{parts}</>;
}

function QueueCard({ item }: { item: QueueItem }) {
  const decide = useDecide();
  const toast = useToast();
  const [requirements, setRequirements] = useState(item.requirements ?? "");
  const [fee, setFee] = useState(item.fee ?? "");
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [error, setError] = useState<string | null>(null);
  const notFound = item.evidence.filter((e) => e.trim() && !item.source_excerpt.toLowerCase().includes(e.toLowerCase()));
  const otherDates = deadlineMismatch([...item.evidence, item.source_excerpt], item.registration_deadline);

  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : "Couldn't save the decision. Try again.");
  const approve = () => {
    setError(null);
    decide.mutate(
      { item, approve: true, requirements: requirements.trim() || null, fee: fee.trim() || null },
      { onSuccess: () => toast(`Approved “${item.title}”. It is now in the feed.`), onError: fail },
    );
  };
  const reject = () => {
    if (!reason) return setError("Choose a reason to reject.");
    const full = reason === "Other" ? details.trim() : details.trim() ? `${reason}: ${details.trim()}` : reason;
    if (!full) return setError("Describe why you reject it.");
    setError(null);
    decide.mutate({ item, approve: false, reason: full }, { onSuccess: () => toast(`Rejected “${item.title}”.`), onError: fail });
  };

  // The duplicate banner below already names the other listing.
  const chips = item.reasons.filter((r) => !(r === "possible_duplicate" && item.duplicate_of));
  return (
    <GlassPanel as="article" aria-label={item.title} className="gap-4 p-5 max-[760px]:p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-[11px] font-bold tracking-[0.06em] uppercase" style={{ color: catText(item.category) }}>
            {CAT_ONE[item.category]} · {item.kind === "submission" ? "Student submission" : "From the pipeline"}
          </span>
          <h2 className="m-0 text-[17px] font-bold">{item.title}</h2>
          <span className="text-[13px] text-muted">
            {item.organizer} · {item.mode === "online" ? "Online" : (item.venue_text ?? "Venue not stated")}
          </span>
        </div>
        <span className="wp-num rounded-xs px-2 py-1 text-xs font-semibold" style={item.days_left < 7 ? { background: "var(--warnBg)", color: "var(--warn)" } : { background: "var(--track)", color: "var(--ink2)" }}>
          {item.days_left} days left · {formatDay(item.registration_deadline)}
        </span>
      </div>

      {chips.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {chips.map((r) => (
            <span key={r} className="rounded-pill border border-line px-2.5 py-0.5 text-xs text-ink2">
              {REASON_LABEL[r]}
            </span>
          ))}
        </div>
      )}

      {otherDates.length > 0 && (
        <p role="note" className="m-0 rounded-sm px-3 py-2 text-[13px] font-semibold" style={{ background: "var(--warnBg)", color: "var(--warn)" }}>
          The page says {otherDates.map((d) => formatDay(`${d}T12:00:00+07:00`)).join(" or ")}, but this listing closes {formatDay(item.registration_deadline)}. Check the deadline before approving.
        </p>
      )}

      {item.duplicate_of && (
        <p role="note" className="m-0 rounded-sm px-3 py-2 text-[13px]" style={{ background: "var(--warnBg)", color: "var(--warn)" }}>
          Possible duplicate of{" "}
          <Link href={`/feed?open=${encodeURIComponent(item.duplicate_of.id)}`} className="font-semibold underline" style={{ color: "var(--warn)" }}>
            “{item.duplicate_of.title}”
          </Link>{" "}
          (closes {formatDay(item.duplicate_of.registration_deadline)}). Check both before approving.
        </p>
      )}

      <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-x-6 gap-y-2 text-[13px]">
        <div>
          <dt className="text-muted">Open to</dt>
          <dd className="m-0">{item.eligible_majors?.length ? item.eligible_majors.join(", ") : "All majors"}</dd>
        </div>
        <div>
          <dt className="text-muted">Semester</dt>
          <dd className="wp-num m-0">{item.min_semester && item.min_semester > 1 ? `${item.min_semester} and up` : "Any"}</dd>
        </div>
        <div>
          <dt className="text-muted">Publishes as</dt>
          <dd className="m-0">
            <TrustBadge level={item.trust_level} />
          </dd>
        </div>
        <div>
          <dt className="text-muted">Source</dt>
          <dd className="m-0">
            {item.source_name} · <span className="font-semibold">{item.source_host}</span>
          </dd>
        </div>
      </dl>

      <figure className="m-0 flex flex-col gap-1.5 rounded-field border border-line bg-inset px-4 py-3">
        <figcaption className="text-xs font-semibold text-muted">From the page on {item.source_host}, evidence highlighted</figcaption>
        <blockquote className="m-0 text-[14px] leading-relaxed whitespace-pre-line text-ink2">
          <Highlighted text={item.source_excerpt} quotes={item.evidence} />
        </blockquote>
        {notFound.length > 0 && (
          <p className="m-0 text-xs font-semibold" style={{ color: "var(--warn)" }}>
            Not found in the excerpt: {notFound.map((q) => `“${q}”`).join(", ")}
          </p>
        )}
      </figure>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-3">
        <TextArea label="Requirements" description="Shown on the card. Leave empty if the source doesn't say." value={requirements} onChange={(e) => setRequirements(e.target.value)} maxLength={600} />
        <div className="flex flex-col gap-1.5">
          <Field label="Fee" description="As the source states it, for example “Free” or “Rp50,000 per team”." value={fee} onChange={(e) => setFee(e.target.value)} maxLength={100} />
        </div>
      </div>

      {rejecting && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-3">
          <Select label="Reason to reject" value={reason} onChange={(e) => setReason(e.target.value)} options={[{ value: "", label: "Choose a reason" }, ...REJECT_REASONS.map((r) => ({ value: r, label: r }))]} />
          <TextArea label={reason === "Other" ? "Describe the reason" : "Details (optional)"} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={300} />
        </div>
      )}

      {error && (
        <p role="alert" className="m-0 text-[13px] font-semibold" style={{ color: "var(--warn)" }}>
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2.5">
        {!rejecting ? (
          <>
            <Button variant="ghost" onClick={approve} loading={decide.isPending} className="!border-transparent !bg-[var(--okBg)] !text-[var(--ok)]">
              Approve and publish
            </Button>
            <Button variant="quiet" onClick={() => setRejecting(true)} disabled={decide.isPending}>
              Reject…
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={reject} loading={decide.isPending}>
              Reject listing
            </Button>
            <Button variant="quiet" onClick={() => (setRejecting(false), setError(null))} disabled={decide.isPending}>
              Cancel
            </Button>
          </>
        )}
      </div>
    </GlassPanel>
  );
}

function Sources() {
  const s = useAdminSources();
  const set = useSetSourceStatus();
  if (s.isPending) return <Skeleton className="h-[300px]" />;
  if (s.isError) return <ErrorState text="Couldn't load the sources." onRetry={() => s.refetch()} retrying={s.isFetching} />;
  if (s.data.length === 0) return <EmptyState title="No sources yet" text="Sources are added by a migration after their terms are checked." />;
  return (
    <GlassPanel className="gap-3 p-5 max-[760px]:p-4">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] border-collapse text-left text-[13px]">
          <caption className="sr-only">Pipeline sources</caption>
          <thead>
            <tr className="text-xs text-muted">
              {["Source", "Kind", "Status", "Last success", "Failures in a row", "Last run", "Actions"].map((h, i) => (
                <th key={i} scope="col" className={`border-b border-line px-3 py-2 font-semibold ${h === "Actions" ? "text-right" : ""}`}>
                  {h === "Actions" ? <span className="sr-only">{h}</span> : h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {s.data.map((row) => {
              const st = STATUS_STYLE[row.status];
              return (
                <tr key={row.id} className="border-b border-line last:border-0">
                  <th scope="row" className="px-3 py-2.5 font-semibold text-ink">
                    {row.name}
                  </th>
                  <td className="px-3 py-2.5 capitalize">{row.kind}</td>
                  <td className="px-3 py-2.5">
                    <span
                      className="inline-flex items-center gap-1 rounded-xs px-2 py-0.5 text-xs font-semibold"
                      style={{ background: st.bg, color: st.ink, border: row.status === "blocked" ? "1px solid var(--danger-solid)" : "1px solid transparent" }}
                    >
                      {row.status === "blocked" && <LockIcon size={12} />}
                      {st.label}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">{row.last_success_at ? checkedAgo(row.last_success_at).replace("Checked ", "") : "Never"}</td>
                  <td className="wp-num px-3 py-2.5">{row.consecutive_failures}</td>
                  <td className="wp-num px-3 py-2.5 text-muted2">
                    {row.last_run ? `${row.last_run.pages} pages · ${row.last_run.new} new · ${row.last_run.published} published · ${row.last_run.needs_review} to review` : "No run yet"}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    {row.status === "blocked" ? (
                      <span className="text-xs text-muted">Can&apos;t re-enable. Replace it.</span>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        loading={set.isPending && set.variables?.id === row.id}
                        onClick={() => set.mutate({ id: row.id, status: row.status === "disabled" ? "ok" : "disabled" })}
                      >
                        {row.status === "disabled" ? "Enable" : "Disable"}
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="m-0 text-xs text-muted">Three failures in a row mark a source degraded. A CAPTCHA, robots.txt block or repeated 403 marks it blocked; it is never bypassed.</p>
    </GlassPanel>
  );
}

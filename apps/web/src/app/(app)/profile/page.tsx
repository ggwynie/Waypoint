"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PilotSection } from "@/components/pilot/pilot-section";
import { CampusPicker } from "@/components/shell/place-pickers";
import { Button } from "@/components/ui/button";
import { ToggleChip } from "@/components/ui/chips";
import { Select } from "@/components/ui/form";
import { GlassPanel } from "@/components/ui/glass-panel";
import { api, ApiError, CATEGORIES, type Category } from "@/lib/api";
import { LogOutIcon } from "@/components/ui/icons";
import { isSharedDemoSession, signOut } from "@/lib/auth";
import { useLogOut } from "@/lib/hooks/log-out";
import { CAT } from "@/lib/categories";
import { formatDay, initialsOf } from "@/lib/format";
import { useProfileView } from "@/lib/hooks/profile";
import { usePatchMe, useResetLearned } from "@/lib/hooks/queries";

export default function ProfilePage() {
  const router = useRouter();
  const qc = useQueryClient();
  const { me, ref, tags, labelOf } = useProfileView();
  const patch = usePatchMe();
  const reset = useResetLearned();
  const [lookingError, setLookingError] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [deleteError, setDeleteError] = useState<string>();
  const [deleting, setDeleting] = useState(false);
  const { logOut, busy: loggingOut } = useLogOut();
  if (!me) return null;

  const toggleTag = (slug: string) => patch.mutate({ tags: me.tags.includes(slug) ? me.tags.filter((t) => t !== slug) : [...me.tags, slug] });
  const toggleLooking = (c: Category) => {
    const next = me.looking_for.includes(c) ? me.looking_for.filter((x) => x !== c) : [...me.looking_for, c];
    if (!next.length) return setLookingError(true);
    setLookingError(false);
    patch.mutate({ looking_for: next });
  };
  const doDelete = async () => {
    setDeleting(true);
    setDeleteError(undefined);
    try {
      await api.deleteMe(confirm);
      await signOut();
      qc.clear();
      router.replace("/login?deleted=1");
    } catch (e) {
      setDeleteError(e instanceof ApiError ? e.message : "Couldn't reach the server. Try again.");
    } finally {
      setDeleting(false);
    }
  };

  const deleteReady = confirm.trim().toLowerCase() === me.email.toLowerCase();
  const section = "flex flex-col gap-2.5";
  const heading = "text-[15px] font-bold";

  return (
    <div className="flex flex-wrap items-start gap-6">
      <GlassPanel aria-label="Profile" className="flex-[999_1_560px] gap-[22px] p-7 max-[760px]:p-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex h-16 w-16 items-center justify-center rounded-full text-[22px] font-bold text-[var(--on-grad)]" style={{ background: "var(--grad-avatar)" }} aria-hidden="true">
            {initialsOf(me.display_name)}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="m-0 font-heading text-[30px] tracking-[-1px]">{me.display_name}</h1>
            <div className="text-sm text-muted">{me.email}</div>
          </div>
          <Button onClick={() => router.push("/setup?redo=1")}>Redo setup</Button>
          <Button onClick={logOut} loading={loggingOut}>
            <LogOutIcon size={18} />
            Log out
          </Button>
        </div>
        <div className="text-[13px] text-muted">Every change re-ranks your feed right away.</div>

        <div className={section}>
          <h2 className={`m-0 ${heading}`}>About you</h2>
          <div className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
            <Select label="Major" value={String(me.major_id)} onChange={(e) => patch.mutate({ major_id: Number(e.target.value) })} options={(ref.majors.data ?? []).map((m) => ({ value: String(m.id), label: m.name }))} />
            <Select label="Semester" value={String(me.semester)} onChange={(e) => patch.mutate({ semester: Number(e.target.value) })} options={Array.from({ length: 14 }, (_, i) => ({ value: String(i + 1), label: `Semester ${i + 1}` }))} />
            <CampusPicker campuses={ref.campuses.data ?? []} districts={ref.districts.data ?? []} value={me.campus_id} onChange={(campus_id) => patch.mutate({ campus_id })} />
          </div>
        </div>

        <div className={section}>
          <h2 className={`m-0 ${heading}`}>I am looking for</h2>
          <div role="group" aria-label="Opportunity types" className="flex flex-wrap gap-2">
            {CATEGORIES.map((c) => (
              <ToggleChip key={c} label={CAT[c].name} category={c} on={me.looking_for.includes(c)} onToggle={() => toggleLooking(c)} />
            ))}
          </div>
          {lookingError && (
            <div role="alert" className="text-[13px] text-warn">
              Pick at least one type.
            </div>
          )}
        </div>

        {(["interest", "skill"] as const).map((kind) => (
          <div key={kind} className={section}>
            <h2 className={`m-0 ${heading}`}>
              {kind === "interest" ? "Interests" : "Skills"}
              {kind === "skill" && <span className="font-normal text-muted"> · matched against what each listing asks for</span>}
            </h2>
            <div role="group" aria-label={kind === "interest" ? "Interests" : "Skills"} className="flex flex-wrap gap-2">
              {tags.filter((t) => t.kind === kind).map((t) => (
                <ToggleChip key={t.slug} label={t.label} on={me.tags.includes(t.slug)} onToggle={() => toggleTag(t.slug)} />
              ))}
            </div>
          </div>
        ))}

        <PilotSection me={me} />

        {/* Kept out of the way but always reachable (R1.4, consent text): closed until opened. */}
        <details className="group flex flex-col gap-2.5 rounded-[16px] border border-line2 p-4 open:border-[var(--danger-solid)]">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-bold [&::-webkit-details-marker]:hidden">
            <span>Account</span>
            <span className="text-[13px] font-semibold text-muted group-open:hidden">Delete account</span>
          </summary>
          <h2 className="m-0 mt-2 text-[15px] font-bold text-warn">Delete account</h2>
          {isSharedDemoSession() ? (
            <p className="m-0 text-[13px] leading-[1.55] text-muted">This is the shared demo account, so it can&apos;t be deleted. Create your own account to keep your data to yourself.</p>
          ) : (
            <>
              <p className="m-0 text-[13px] leading-[1.55] text-muted">Removes your profile, saved items, reminders and feedback right away. This can&apos;t be undone.</p>
              {deleteOpen ? (
                <>
                  <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-ink2">
                    Type {me.email} to confirm
                    <input
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                      autoComplete="off"
                      aria-invalid={!!deleteError}
                      className="box-border h-[42px] rounded-field border border-line bg-inset2 px-3 font-[inherit] text-sm text-ink"
                    />
                  </label>
                  {deleteError && (
                    <div role="alert" className="text-[13px] text-warn">
                      {deleteError}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2.5">
                    <Button
                      onClick={doDelete}
                      disabled={!deleteReady}
                      loading={deleting}
                      className="!border-0 font-bold !text-[var(--on-danger)] disabled:!opacity-100"
                      style={{ background: deleteReady ? "var(--danger-solid)" : "var(--swOff)" }}
                    >
                      Delete my account
                    </Button>
                    <Button
                      variant="quiet"
                      onClick={() => {
                        setDeleteOpen(false);
                        setConfirm("");
                        setDeleteError(undefined);
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </>
              ) : (
                <Button className="self-start !text-warn" style={{ borderColor: "var(--danger-solid)" }} onClick={() => setDeleteOpen(true)}>
                  Delete account…
                </Button>
              )}
            </>
          )}
        </details>
      </GlassPanel>

      <div className="flex flex-[1_1_340px] flex-col gap-6">
        <GlassPanel as="aside" aria-label="What Waypoint learned" className="gap-3.5 p-6 max-[760px]:p-4">
          <h2 className="m-0 font-heading text-[22px] tracking-[-0.5px]">What Waypoint learned</h2>
          <p className="m-0 text-[13px] leading-[1.55] text-muted">
            From your Not relevant clicks. Each one multiplies that topic by ×0.8 in the interest part of Fit, never below ×0.5, and it recovers on its own in about two weeks.
          </p>
          {me.learned.length === 0 ? (
            <div className="text-[13px] text-muted">Nothing learned yet. Every topic counts at full weight (×1.0).</div>
          ) : (
            me.learned.map((l) => (
              <div key={l.tag} className="inset flex flex-col gap-1.5 rounded-btn px-3.5 py-3">
                <div className="flex justify-between text-sm">
                  <span className="font-semibold">{labelOf(l.tag)}</span>
                  <span className="wp-num" style={{ color: "var(--cat-competition-text)" }}>
                    ×{l.weight.toFixed(2)}
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-[6px] bg-track">
                  <div className="h-full bg-gold" style={{ width: `${Math.round(l.weight * 100)}%` }} />
                </div>
                <div className="text-xs text-muted">Last marked not relevant on {formatDay(l.last_clicked_at)}</div>
              </div>
            ))
          )}
          <Button size="sm" className="self-start" onClick={() => reset.mutate()} loading={reset.isPending} disabled={me.learned.length === 0}>
            Reset to full weight
          </Button>
        </GlassPanel>

      </div>
    </div>
  );
}

import {
  ApiError,
  feedItem,
  me,
  queueItem,
  reminder,
  savedItem,
  sourceRow,
  submission,
  type Campus,
  type District,
  type FeedItem,
  type FeedQuery,
  type FoundTiming,
  type Major,
  type Me,
  type MePatch,
  type Outcome,
  type QueueItem,
  type Reminder,
  type SavedItem,
  type SourceRow,
  type Submission,
  type SubmissionInput,
  type Tag,
} from "./types";
import { z } from "zod";

export type SavedPatch = { muted?: boolean; found_timing?: FoundTiming | null; outcome?: Outcome | null };

export interface WaypointApi {
  getMe(): Promise<Me>;
  putMe(body: MePatch & { consent_version: string }): Promise<Me>;
  patchMe(body: MePatch): Promise<Me>;
  deleteMe(confirmEmail: string): Promise<void>;
  getFeed(query?: FeedQuery): Promise<FeedItem[]>;
  getSaved(): Promise<SavedItem[]>;
  save(id: string): Promise<void>;
  unsave(id: string): Promise<void>;
  patchSaved(id: string, body: SavedPatch): Promise<void>;
  getReminders(): Promise<Reminder[]>;
  feedback(opportunityId: string, kind: "not_relevant" | "undo_not_relevant"): Promise<void>;
  resetLearned(): Promise<void>;
  majors(): Promise<Major[]>;
  campuses(): Promise<Campus[]>;
  districts(): Promise<District[]>;
  tags(): Promise<Tag[]>;
  submit(body: SubmissionInput): Promise<Submission>;
  mySubmissions(): Promise<Submission[]>;
  adminQueue(): Promise<QueueItem[]>;
  approve(item: QueueItem, body: { requirements: string | null; fee: string | null }): Promise<void>;
  reject(item: QueueItem, reason: string): Promise<void>;
  adminSources(): Promise<SourceRow[]>;
  setSourceStatus(id: number, status: "ok" | "disabled"): Promise<void>;
  joinPilot(consentVersion: string): Promise<Me>;
  patchPilot(keepAccount: boolean): Promise<Me>;
  rate(opportunityId: string, rankPosition: number, relevant: boolean): Promise<void>;
  impression(opportunityId: string): Promise<void>;
}

type TokenSource = () => Promise<string | null>;

export function createHttpApi(baseUrl: string, getToken: TokenSource): WaypointApi {
  async function call<T>(method: string, path: string, body?: unknown, schema?: z.ZodType<T>): Promise<T> {
    const token = await getToken();
    let res: Response;
    try {
      res = await fetch(`${baseUrl}/v1${path}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new ApiError(0, "network", "Couldn't reach the server. Try again.");
    }
    if (res.status === 204) return undefined as T;
    const json: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const err = (json as { error?: { code?: string; message?: string; details?: unknown[] } } | null)?.error;
      throw new ApiError(res.status, err?.code ?? "internal", err?.message ?? "Something went wrong.", err?.details ?? []);
    }
    return schema ? schema.parse(json) : (json as T);
  }
  const q = (query?: FeedQuery) => {
    const p = new URLSearchParams();
    if (query?.category) p.set("category", query.category);
    if (query?.q) p.set("q", query.q);
    p.set("limit", "50");
    return `?${p.toString()}`;
  };
  return {
    getMe: () => call("GET", "/me", undefined, me),
    putMe: (body) => call("PUT", "/me", body, me),
    patchMe: (body) => call("PATCH", "/me", body, me),
    deleteMe: (confirm_email) => call("DELETE", "/me", { confirm_email }),
    getFeed: (query) => call("GET", `/feed${q(query)}`, undefined, z.array(feedItem)),
    getSaved: () => call("GET", "/saved", undefined, z.array(savedItem)),
    save: (id) => call("POST", `/saved/${encodeURIComponent(id)}`),
    unsave: (id) => call("DELETE", `/saved/${encodeURIComponent(id)}`),
    patchSaved: (id, body) => call("PATCH", `/saved/${encodeURIComponent(id)}`, body),
    getReminders: () => call("GET", "/reminders", undefined, z.array(reminder)),
    feedback: (opportunity_id, kind) => call("POST", "/feedback", { opportunity_id, kind }),
    resetLearned: () => call("DELETE", "/feedback/learned"),
    majors: () => call("GET", "/ref/majors"),
    campuses: () => call("GET", "/ref/campuses"),
    districts: () => call("GET", "/ref/districts"),
    tags: () => call("GET", "/ref/tags"),
    submit: (body) => call("POST", "/submissions", body, submission),
    mySubmissions: () => call("GET", "/submissions/mine", undefined, z.array(submission)),
    adminQueue: () => call("GET", "/admin/queue", undefined, z.array(queueItem)),
    approve: (item, body) => call("POST", `/admin/${item.kind === "submission" ? "submissions" : "opportunities"}/${encodeURIComponent(item.id)}/approve`, body),
    reject: (item, reason) => call("POST", `/admin/${item.kind === "submission" ? "submissions" : "opportunities"}/${encodeURIComponent(item.id)}/reject`, { reason }),
    adminSources: () => call("GET", "/admin/sources", undefined, z.array(sourceRow)),
    setSourceStatus: (id, status) => call("PATCH", `/admin/sources/${id}`, { status }),
    joinPilot: (pilot_consent_version) => call("POST", "/pilot/join", { pilot_consent_version }, me),
    patchPilot: (keep_account) => call("PATCH", "/pilot/me", { keep_account }, me),
    rate: (opportunity_id, rank_position, relevant) => call("POST", "/ratings", { opportunity_id, rank_position, relevant }),
    impression: (opportunity_id) => call("POST", "/impressions", { opportunity_id }),
  };
}

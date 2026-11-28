import { createHttpApi, type WaypointApi } from "./client";
import { createMockApi } from "./mock/server";
import { getToken } from "../auth";

const raw = (process.env.NEXT_PUBLIC_API_URL ?? "").trim();

/** True while the web app runs against the in-browser demo API instead of FastAPI. */
export const isDemo = raw === "";

/** Prefix for API paths: "" when NEXT_PUBLIC_API_URL is "/" (API served on the same domain under /v1), else the URL without a trailing slash. */
export const apiBase = raw.replace(/\/+$/, "");

export const api: WaypointApi = isDemo ? createMockApi() : createHttpApi(apiBase, getToken);

export * from "./types";
export type { SavedPatch, WaypointApi } from "./client";

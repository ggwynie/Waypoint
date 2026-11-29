# Waypoint

Waypoint helps university students from semester 5 onward find internships, seminars, calls for papers and competitions that fit them, in time to apply. Every listing gets a transparent **Fit** score (0–100) with a breakdown of why, sits on a 3D map of how far it is from you, and saved items send reminders 7, 3 and 1 days before the deadline.

Team **Last Minutes Commit**, STACK 2026.

| Member | Role |
|---|---|
| Chelsea Arlyn | W1 Product & validation (team leader) |
| Gwyneth Eunice Widjaja | W2 Frontend & UX |
| Clay Micholaz Fu | W3 Backend & data pipeline |

## Status

Built so far, and what is still to come. Planned parts are never shown as done.

| Part | Status |
|---|---|
| Web app (`apps/web`): log in, sign up, password reset, 4-step setup, Home with 3D map, All opportunities, Saved, Reminders, Radius & location, Profile, Submit a listing, Admin queue and sources, pilot join and top-five rating, dark and light theme | Built, running on demo data until `NEXT_PUBLIC_API_URL` points at the deployed API |
| API (`apps/api`, FastAPI), shared core (`packages/core`, ranking) and migrations (`supabase/migrations`) | Built and tested; deploys to Vercel as a second project (`index.py`, `vercel.json`); build verified locally with `vercel build`, not deployed yet |
| Supabase Auth (email and password, email confirmation, password reset) | Connected in the web app |
| Database (Supabase Postgres, schema `app`) | Migrations 1–2 applied; migration 3 (`pilot_participants`) written, not applied yet. Majors, tags, the 6 sources, all 7,285 kecamatan and 1,165 campuses in Indonesia loaded |
| Data pipeline (`pipeline/`): crawl, LLM extraction, validation, merge | Built. First live run (28 Nov) fetched pages from 4 of 6 sources, but the free model was rate-limited upstream, so no listing was extracted yet |
| Scheduled jobs (daily crawl, expiry, reminder emails) | Workflows written (`.github/workflows`); need repository secrets before they run |

## Simulated parts and known limitations

- **Demo data.** While `NEXT_PUBLIC_API_URL` is empty, the web app talks to an in-browser stand-in for the API (`apps/web/src/lib/api/mock`). The 8 listings, the profile and all saves live in the browser's `localStorage`. The app labels this with "Demo data for UI illustration only".
- **Demo Fit scores.** The stand-in computes Fit with the team's Fit rules so the demo re-ranks when you change the radius. The real ranking will live only in `packages/core/waypoint_core/ranking.py`; the web components only display the `fit` and `fit_parts` they receive.
- **Sign-in.** Sign up, log in, log out and password reset use Supabase Auth with email confirmation. Without the Supabase values in `apps/web/.env.local`, the app falls back to a local demo session.
- **Schematic map.** Coastline, river and streets are illustrative; distances and directions are real.
- **No reminder emails yet.** The reminder job is built but no email has been sent: it needs `RESEND_API_KEY` and `MAIL_FROM`.
- **No listings extracted yet.** The free Gemma model on OpenRouter shares a rate limit with every free user and answered 429 on the first run; the Gemini fallback needs `GEMINI_API_KEY` and `GEMINI_MODEL`. The two UBM sources answered HTTP 523 (site unreachable) that day.
- **Campus list.** 1,165 campuses come from Wikidata (searchable by short names such as Binus or UGM); PDDikti lists more, without coordinates. Each university has one location, so a student at another branch (Binus Alam Sutera, for example) measures distance from home; the app says so when "My campus" is picked.
- **Location matching.** On-site listings map to a kecamatan only when the page names it with its city, or the name is unique in Indonesia; otherwise they go to the admin queue (`city_unmapped`).

## Run it locally

Supported environment: Node.js 20 or newer, pnpm 10 (via Corepack), latest Chrome, Edge, Firefox or Safari. Desktop first, usable at 375 px wide.

```bash
corepack pnpm install
corepack pnpm --filter web dev
```

Open http://localhost:3000.

**Accounts:** put `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in `apps/web/.env.local` and add `http://localhost:3000/**` (and your Vercel URL with `/**`) to the Supabase Auth redirect URLs, so both the confirmation link and the password-reset link (`/auth/callback?next=/reset-password`) are accepted, then sign up and confirm the email to run setup. With those values empty, log in with `rani@example.com` and any password to see the seeded demo profile.

Add `?demo=slow`, `?demo=error` or `?demo=empty` to any app URL to see the waking-server notice, the error state with Retry, or the empty state.

### API, database and pipeline

Needs Python 3.12 and [uv](https://docs.astral.sh/uv/). Copy `.env.example` to `.env` and fill it in locally (never commit it).

```bash
uv sync
uv run python db/migrate.py status          # which migrations are applied
uv run python db/migrate.py apply --yes     # apply pending migrations
uv run python db/seeds/load.py --yes        # reference data and sources
uv run fastapi dev apps/api/waypoint_api/main.py
uv run waypoint-pipeline run --fixtures --dry-run
```

Python tests build a throwaway local Postgres with `pgserver`; they never touch the shared project.

### Deploy on Vercel (one project, two services)

The proposal planned Render, but a Render Blueprint needs a payment card, so web and API run as one Vercel project on the free Hobby plan, using Vercel Services (beta). `vercel.json` defines:

- `web`: `apps/web` (Next.js), public at every path except `/v1`.
- `api`: repository root (`index.py` → `waypoint_api.main:app`, installed from `uv.lock`, only `apps/api` and `packages/core` bundled), public at `/v1/*`. The API sees the original path, so its `/v1` routes need no change.

No bindings: the web calls the API only from the browser, on the same domain. Import the repository once with Root Directory `./`, then set these environment variables:

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `NEXT_PUBLIC_API_URL` = `/` (same domain).
- `DATABASE_URL` (Supabase transaction pooler, port **6543**), `SUPABASE_URL`, `SUPABASE_JWKS_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `REMINDER_LINK_HMAC_KEY`, `WEB_ORIGIN` (the project's production URL, no trailing slash).

Scheduled jobs stay on GitHub Actions. `render.yaml` stays for a host with a card on file.

### Checks

```bash
uv run ruff check . && uv run ruff format --check . && uv run mypy packages/core
uv run pytest
corepack pnpm --filter web lint
corepack pnpm --filter web typecheck
corepack pnpm --filter web test
```

## Repository layout

```
apps/web/        Next.js 15 web app (built)
apps/api/        FastAPI API
packages/core/   enums, time rules, ranking.py
supabase/        SQL migrations
db/              migrate.py, seeds
pipeline/        crawler, extraction, jobs, fixtures
.github/         CI, daily pipeline, expiry and reminder jobs
```


## Dependencies

Web app (`apps/web/package.json`):

| Package | Why |
|---|---|
| Next.js 15, React 19, TypeScript | App framework |
| Tailwind CSS 4 | Utility classes mapped onto the design tokens in `src/styles/tokens.css` |
| TanStack Query 5 | Data fetching, caching, optimistic save and undo |
| Zod 3 | Validates API responses against the agreed data shapes |
| Vitest, Testing Library, jsdom | Unit and component tests |
| ESLint (`eslint-config-next`) | Linting |

API and pipeline (`pyproject.toml` files):

| Package | Why |
|---|---|
| FastAPI, Pydantic 2, uvicorn | API |
| psycopg 3 + psycopg-pool | Postgres with parameterized SQL, no ORM |
| PyJWT (crypto) | Verifies Supabase JWTs against JWKS |
| httpx | Crawler, model calls, Resend and Supabase admin calls |
| selectolax, trafilatura | Link discovery and main-text extraction |
| pytest, respx, pgserver, ruff, mypy | Tests and checks |

Fonts: Inter and Space Grotesk from Google Fonts (SIL Open Font License), loaded with `next/font`.

## Third-party resources

- **Region codes and kecamatan centroids.** [cahyadsn/wilayah](https://github.com/cahyadsn/wilayah) and [cahyadsn/wilayah_boundaries](https://github.com/cahyadsn/wilayah_boundaries) (MIT, Kepmendagri 2025 codes). Rebuild with `db/seeds/build_reference.py`.
- **Campuses.** [Wikidata](https://www.wikidata.org/) (CC0): higher-education institutions in Indonesia with coordinates; the query is in `db/seeds/build_reference.py`.
- **Design.** The UI follows the team's Dashboard mockup (`Main.dc.html`, `MainAuth.dc.html`). Icons are simple stroke SVGs drawn for this project.

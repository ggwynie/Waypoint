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
| Web app (`apps/web`): log in, sign up, 4-step setup, Home with 3D map, All opportunities, Saved, Reminders, Radius & location, Profile, dark and light theme | Built, running on demo data |
| Admin queue and sources screen | Built, on demo data until the web points at the API |
| Submit a listing screen | Not built yet |
| API (`apps/api`, FastAPI), shared core (`packages/core`, ranking) and migrations (`supabase/migrations`) | Built and tested; not deployed to Render yet |
| Supabase Auth (email and password, email confirmation) | Connected in the web app |
| Database (Supabase Postgres, schema `app`) | Migrations applied; majors, tags and the 6 sources seeded; districts and campuses not loaded yet |
| Data pipeline (`pipeline/`): crawl, LLM extraction, validation, merge | Built; dry runs fetch all 6 sources; no model key yet, so nothing is extracted |
| Scheduled jobs (daily crawl, expiry, reminder emails) | Workflows written (`.github/workflows`); need repository secrets before they run |

## Simulated parts and known limitations

- **Demo data.** While `NEXT_PUBLIC_API_URL` is empty, the web app talks to an in-browser stand-in for the API (`apps/web/src/lib/api/mock`). The 8 listings, the profile and all saves live in the browser's `localStorage`. The app labels this with "Demo data for UI illustration only".
- **Demo Fit scores.** The stand-in computes Fit with the team's Fit rules so the demo re-ranks when you change the radius. The real ranking will live only in `packages/core/waypoint_core/ranking.py`; the web components only display the `fit` and `fit_parts` they receive.
- **Sign-in.** Sign up, log in and log out use Supabase Auth with email confirmation. Password reset is not built yet. Without the Supabase values in `apps/web/.env.local`, the app falls back to a local demo session.
- **Schematic map.** Coastline, river and streets are illustrative; distances and directions are real.
- **No reminder emails yet.** The reminder job is built but no email has been sent: it needs `RESEND_API_KEY` and `MAIL_FROM`.
- **No districts yet.** Until the kecamatan dataset is loaded, on-site listings go to the admin queue (`city_unmapped`) and setup cannot pick a home district.

## Run it locally

Supported environment: Node.js 20 or newer, pnpm 10 (via Corepack), latest Chrome, Edge, Firefox or Safari. Desktop first, usable at 375 px wide.

```bash
corepack pnpm install
corepack pnpm --filter web dev
```

Open http://localhost:3000.

**Accounts:** put `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in `apps/web/.env.local` and add `http://localhost:3000/auth/callback` to the Supabase Auth redirect URLs, then sign up and confirm the email to run setup. With those values empty, log in with `rani@example.com` and any password to see the seeded demo profile.

Add `?demo=slow`, `?demo=error` or `?demo=empty` to any app URL to see the waking-server notice, the error state with Retry, or the empty state.

### API, database and pipeline

Needs Python 3.12 and [uv](https://docs.astral.sh/uv/). Copy `.env.example` to `.env` and fill it in locally (never commit it).

```bash
uv sync
uv run python db/migrate.py status          # which migrations are applied
uv run python db/seeds/load.py --yes        # reference data and sources
uv run fastapi dev apps/api/waypoint_api/main.py
uv run waypoint-pipeline run --fixtures --dry-run
```

Python tests build a throwaway local Postgres with `pgserver`; they never touch the shared project.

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

- **Design.** The UI follows the team's Dashboard mockup (`Main.dc.html`, `MainAuth.dc.html`). Icons are simple stroke SVGs drawn for this project.

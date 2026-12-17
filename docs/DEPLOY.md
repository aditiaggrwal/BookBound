# Deploying BookBound

BookBound needs Postgres with the **pgvector** extension: lands and bridges find nearby books with
pgvector's `<=>` distance. Neon, Supabase and Vercel Postgres all offer it. The first migration runs
`CREATE EXTENSION IF NOT EXISTS vector`, so the database user must be allowed to create it.

## Vercel (and Cursor Apps, which publish through the same config)

`vercel.json` holds everything. `pnpm build`:

1. builds the web app into `public/`,
2. bundles the API (`apps/api/src/hosted.ts`) into `api/app.bundle.mjs`, with the SQL migrations inlined,
3. applies migrations if `DATABASE_URL` is set at build time.

The function also applies any missing migrations on cold start, so a build without database access is fine.
Migrations are tracked in `schema_migrations` and run under an advisory lock.

Set these environment variables:

| Variable | Needed | What it does |
| --- | --- | --- |
| `DATABASE_URL` | yes | Postgres connection. A pooled URL is fine. |
| `DATABASE_URL_UNPOOLED` | if the host gives one | Direct connection used for migrations. |
| `LLM_PROVIDER` and its key | for real tags | `gemini`, `openai` or `anthropic`, as in `.env.example`. |
| `REVIEW_ADMIN_TOKEN` | for tag review | Without it, tag review is closed in production. |
| `CRON_SECRET` | optional | See below. |

### How books get tagged when hosted

There is no long-running worker on serverless. After an API response, the function keeps running for up to
40 seconds (`waitUntil`) and tags waiting books. The library page polls every few seconds while books are
tagging, which keeps that going. A function that times out mid-book leaves the job `running`; it is picked
up again after 10 minutes.

To tag without anyone on the site, call `GET /api/enrichment/run` with `Authorization: Bearer $CRON_SECRET`
from a scheduler. Vercel Cron does this for you, but plans below Pro only allow daily crons, so none is
configured by default.

## Any Node host (Render, Fly, a VM)

```
pnpm install
pnpm build
pnpm start
```

`pnpm start` runs one process that serves `public/`, the API, and the tagging worker, on `PORT`.

## Local development

Unchanged: `docker compose up -d`, `pnpm db:migrate`, `pnpm dev`.

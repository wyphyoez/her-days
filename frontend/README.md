# Her days Mini App frontend

Production Pages project: `her-days-mini-app.pages.dev`.

This is a mobile-first, Burmese-language static frontend for the existing Her days Worker API. It intentionally uses plain HTML, CSS and JavaScript so the approved Cloudflare Workers + Hono + TypeScript + D1 backend architecture remains unchanged.

## Deploy to Cloudflare Pages

Create a separate **Cloudflare Pages** project connected to `wyphyoez/her-days`:

- Production branch: `main`
- Root directory: `frontend`
- Framework preset: `None`
- Build command: leave empty
- Build output directory: `.`

This is Cloudflare's native Git integration; GitHub Actions are not required.

After the first successful deployment, copy the exact Pages URL, for example `https://<your-pages-project>.pages.dev`.

## Configure the API CORS origin

In **Workers & Pages → her-days-api → Settings → Variables and Secrets**, change the plain-text `CORS_ORIGIN` variable from the placeholder to the exact frontend origin, including `https://` and without a trailing slash. Redeploy the Worker after changing it.

The frontend currently calls `https://her-days-api.wyphyoez.workers.dev`. Update `API_BASE` in `app.js` only if the Worker URL changes.

## Required Worker secrets

- `TELEGRAM_BOT_TOKEN` — Telegram bot token (already configured by the project owner).
- `TELEGRAM_WEBHOOK_SECRET` — required by `POST /telegram/webhook`.
- `AUTH_BOOTSTRAP_SECRET` — only for the server-only legacy bootstrap endpoint; never put it in frontend code.

The Mini App login endpoint verifies the Telegram-provided `initData` using `TELEGRAM_BOT_TOKEN`. Never accept a Telegram user ID supplied directly by the browser as proof of identity.

## Add the Mini App launch button

After Pages is deployed, configure the bot's menu button in BotFather to open the exact Pages URL as a Web App. The app must be opened inside Telegram so `Telegram.WebApp.initData` is available. A normal browser visit intentionally does not authenticate.

## Deployment note

The Pages project watches repository changes on `main`; its root directory is `frontend`.

## Current frontend features

- Telegram Mini App authentication and short-lived in-tab session token
- Profile summary and profile updates
- Period start/end records, flow and notes
- Cycle prediction display
- User data export
- Burmese-first mobile UI

## Important status notes

- The API and frontend must be tested together after the Pages URL is configured.
- The current backend uses `CORS_ORIGIN`; leaving its placeholder value blocks browser requests.
- Account deletion is intentionally not exposed as a casual UI button; deletion behavior and D1 foreign-key cascades need a separate verification before production.
- Cycle and ovulation dates are estimates, not medical advice or contraception.
- Do not enter real sensitive health data until authentication, database isolation, export/deletion and privacy flows have been reviewed.

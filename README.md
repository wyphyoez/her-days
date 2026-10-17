# Her days — @OurHerdaysbot

Cloudflare Workers + TypeScript + Hono starter for a Burmese-language period and pregnancy tracking Telegram bot.

## Cloudflare Git integration

This repository is connected to Cloudflare Workers Builds. Commits pushed to `main` should trigger Cloudflare's native build and deployment pipeline.

## Current repository status

Implemented in this starter:
- `GET /` and `GET /health`
- Telegram webhook at `POST /telegram/webhook`, protected by Telegram's secret-token header
- Basic `/start`, `/help`, `/period`, `/predictions`, `/privacy`, and `/consent` command replies
- D1 schema for users, auth tokens, period logs, pregnancy logs, and opt-in partner links
- GitHub Actions workflow for typecheck, tests, D1 migrations, and Worker deployment

**Not production-complete yet:** authenticated profile CRUD, real period logging and predictions, Groq AI calls/key failover, Telegram identity verification, consent persistence, partner workflows, and account deletion still need implementation and tests. Do not collect real reproductive-health data until those are complete and reviewed.

## Architecture

- Cloudflare Workers + Hono + TypeScript
- Cloudflare D1 database: `her-days-db`
- Groq integration is planned; no API key is required until that feature is implemented.

## GitHub Actions setup

In repository **Settings → Secrets and variables → Actions**, add:
- `CLOUDFLARE_ACCOUNT_ID`: your Cloudflare account ID
- `CLOUDFLARE_API_TOKEN`: a least-privilege token with Workers Scripts edit and D1 edit permissions

Then push to `main` or run the workflow manually from the Actions tab.

## Local development

```bash
npm install
npm run typecheck
npm test
npm run dev
```

Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET` as Worker secrets before configuring the Telegram webhook. Never commit real tokens or API keys.

## Health disclaimer

Cycle and ovulation predictions are estimates, not medical advice or contraception. Pregnancy due dates require clinical confirmation. Add a privacy policy, verified user onboarding, consent persistence, rate limiting, and a security review before production launch.

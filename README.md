# Her days — @OurHerdaysbot

Cloudflare Workers + TypeScript + Hono starter for a Burmese-language period and pregnancy tracking Telegram bot.

## Cloudflare Git integration

This repository is connected to Cloudflare Workers Builds. Commits pushed to `main` should trigger Cloudflare's native build and deployment pipeline.

## Current repository status

Implemented in the current Core MVP:
- `GET /` and `GET /health`
- Telegram webhook at `POST /telegram/webhook`, protected by Telegram's secret-token header and private-chat-only handling
- Reply Keyboard for main navigation, Inline Keyboard callback actions for profile/period flows, and a cancel action for pending input
- Telegram command menu registered through `setMyCommands` on `/start`
- Profile cycle/period length settings, period start/end logging, recent history, and estimated cycle predictions
- A cancel action that clears an in-progress text-entry flow
- D1 schema for users, auth tokens, period logs, pregnancy logs, and opt-in partner links

**Not production-complete yet:** data export/deletion, persistent consent management, authenticated Mini App/API profile CRUD, partner-sharing flows, AI chat/key failover, and comprehensive privacy/security testing. Predictions are estimates, not contraception or medical advice. Do not use real sensitive health data until privacy and security review is complete.

## Architecture

- Cloudflare Workers + Hono + TypeScript
- Cloudflare D1 database: `her-days-db`
- Groq integration is planned; no API key is required until that feature is implemented.

## Deployment

This repository uses Cloudflare Workers Builds for native Git-based deployment. The configured production branch is `main`; pushes to `main` trigger Cloudflare's build/deploy pipeline when the Worker is connected under **Workers & Pages → her-days-api → Settings → Builds**.

Before relying on automatic deployment, verify the latest build under **Workers & Pages → her-days-api → Builds**. This project does not require GitHub Actions for deployment.

For a manual deployment from the project directory, use Wrangler:
```bash
npm install
npm run typecheck
npm test
npx wrangler d1 migrations apply DB --remote
npx wrangler deploy
```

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

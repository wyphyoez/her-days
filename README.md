# Her days — @OurHerdaysbot

Production-oriented Cloudflare Worker API for period tracking, calendar-based ovulation estimates, pregnancy context, consent-gated Groq AI, and permission-controlled partner sharing.

## Architecture

- Cloudflare Workers + TypeScript + Hono
- Cloudflare D1 for user profiles and reproductive-health records
- Groq Chat Completions using `llama-3.1-8b-instant`, with up to five API keys tried sequentially
- GitHub Actions for typecheck, tests, D1 migrations, and deployment

## Deploy

1. `npm install`
2. Confirm the `database_id` in `wrangler.toml` matches your D1 database.
3. `npx wrangler secret put AUTH_BOOTSTRAP_SECRET` (use a random value with at least 32 characters).
4. `npx wrangler secret put GROQ_API_KEY_1` and repeat for keys 2–5. Missing keys are skipped.
5. `npx wrangler d1 migrations apply DB --remote`
6. `npm run typecheck && npm test && npx wrangler deploy`
7. Create GitHub Actions secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` to enable automatic deployment from `main`.
8. Provision the first user with `POST /admin/bootstrap-user`, header `x-bootstrap-secret`, body `{"display_name":"Example"}`. Store the returned token securely. Remove `AUTH_BOOTSTRAP_SECRET` after provisioning and redeploy; create additional users only through a separately authenticated admin workflow.

## API (Bearer token required under `/api`)

- `GET /health` — health check (public)
- `GET /api/me`, `PATCH /api/me`
- `POST /api/periods`, `GET /api/periods`
- `GET /api/predictions`
- `GET /api/pregnancy`, `PUT /api/pregnancy`, `DELETE /api/pregnancy`
- `POST /api/consent/ai` with `{"consent":true}`
- `POST /api/ask` with `{"message":"..." }`
- `POST /api/partners/invite` with `{"partner_user_id":"..." }`
- `POST /api/partners/:id/accept`
- `PATCH /api/partners/:id/sharing` with `{"share_period_data":true}`
- `GET /api/partners/:id/shared-periods`
- `DELETE /api/account`

## Security and health limitations

- API tokens are high-entropy, stored as SHA-256 hashes, and expire after 90 days. Use TLS only.
- The bootstrap endpoint must be protected by a high-entropy secret and disabled after initial provisioning. For a public production signup, replace it with verified Telegram identity/OAuth and abuse protection; do not expose unrestricted bootstrap.
- The Groq system prompt receives only a bounded profile context. Chat messages are not persisted by this API. Provider processing is still subject to Groq's applicable terms and retention policy; disclose that before consent.
- Telegram webhook endpoint `/telegram/webhook` checks Telegram webhook secret token header, supports `/start`, `/help`, `/period`, `/predictions`, `/privacy`, `/consent`, `/revoke-consent`, and `/delete-account`. Free-text AI chat is enabled only after the user sends `/consent`. Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET` as Worker secrets, then configure the webhook using Telegram’s `setWebhook` API with `secret_token`. The bot does not trust a Telegram user ID supplied by an ordinary API request. For Mini App authentication, verify Telegram `initData` server-side before accepting it.
- Calendar predictions are rough estimates, not medical advice or contraception. Pregnancy due-date estimates require clinical confirmation. Seek urgent care for severe pain, fainting, heavy bleeding, or pregnancy with pain/bleeding.
- Before production launch, add a formal privacy policy, data export, rate limiting at the edge, verified user onboarding, monitoring without sensitive payloads, and security review.

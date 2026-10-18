/** Cloudflare Worker bindings and optional secrets used by Her days. */
export interface Env {
  DB: D1Database;
  APP_NAME: string;
  CORS_ORIGIN: string;
  AI_ENABLED: string;
  AUTH_BOOTSTRAP_SECRET?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  GROQ_API_KEY_1?: string;
  GROQ_API_KEY_2?: string;
  GROQ_API_KEY_3?: string;
  GROQ_API_KEY_4?: string;
  GROQ_API_KEY_5?: string;
}

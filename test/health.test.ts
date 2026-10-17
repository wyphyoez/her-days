import { describe, expect, it } from "vitest";
import app from "../src/index";

describe("Her days Worker", () => {
  it("returns service health", async () => {
    const response = await app.request("/health", {}, {
      APP_NAME: "Her days",
      CORS_ORIGIN: "",
      AI_ENABLED: "false",
      DB: {} as D1Database
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, service: "her-days-api" });
  });


  it("returns JSON for unknown API routes", async () => {
    const response = await app.request("/api/not-a-route", {}, {
      APP_NAME: "Her days",
      CORS_ORIGIN: "",
      AI_ENABLED: "false",
      DB: {} as D1Database
    });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Not found" });
  });

  it("protects the Telegram webhook with its secret header", async () => {
    const response = await app.request("/telegram/webhook", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: { text: "/start", chat: { id: 1, type: "private" }, from: { id: 1 } } })
    }, {
      APP_NAME: "Her days",
      CORS_ORIGIN: "",
      AI_ENABLED: "false",
      TELEGRAM_WEBHOOK_SECRET: "test-secret",
      TELEGRAM_BOT_TOKEN: "test-token",
      DB: {} as D1Database
    });
    expect(response.status).toBe(401);
  });
  it("protects profile, period, export, and deletion APIs", async () => {
    const env = {
      APP_NAME: "Her days",
      CORS_ORIGIN: "",
      AI_ENABLED: "false",
      DB: {} as D1Database
    };
    const requests = [
      app.request("/api/profile", {}, env),
      app.request("/api/periods", {}, env),
      app.request("/api/export", {}, env),
      app.request("/api/account", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirm: "DELETE MY DATA" }) }, env)
    ];
    const responses = await Promise.all(requests);
    for (const response of responses) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Unauthorized" });
    }
  });

  it("rejects bootstrap requests without the configured secret", async () => {
    const response = await app.request("/api/auth/bootstrap", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ telegramUserId: "123456789" })
    }, {
      APP_NAME: "Her days",
      CORS_ORIGIN: "",
      AI_ENABLED: "false",
      AUTH_BOOTSTRAP_SECRET: "server-only-secret",
      DB: {} as D1Database
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Unauthorized" });
  });
});

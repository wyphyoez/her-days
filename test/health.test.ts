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
});

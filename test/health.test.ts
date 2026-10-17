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
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { createGroqAnswer, type AiEnv } from "../src/ai/groq";

const env: AiEnv = {
  AI_ENABLED: "true",
  GROQ_MODEL: "openai/gpt-oss-20b",
  GROQ_API_KEY_1: "test-key"
};

afterEach(() => vi.unstubAllGlobals());

describe("Groq AI client", () => {
  it("does not call the provider when AI is disabled", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(createGroqAnswer({ ...env, AI_ENABLED: "false" }, "hello")).rejects.toThrow("AI is disabled");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects empty or overlong questions before calling the provider", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(createGroqAnswer(env, "   ")).rejects.toThrow("Invalid question length");
    await expect(createGroqAnswer(env, "a".repeat(501))).rejects.toThrow("Invalid question length");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends only the question and explicitly provided dates, with a bounded output", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: "မင်္ဂလာပါ" } }]
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    const answer = await createGroqAnswer(env, "မေးခွန်း", ["2026-10-01", "2026-09-03"]);
    expect(answer).toBe("မင်္ဂလာပါ");
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe("openai/gpt-oss-20b");
    expect(JSON.stringify(body.messages)).toContain("2026-10-01");
    expect(JSON.stringify(body.messages)).not.toContain("test-key");
    expect(body.max_tokens).toBe(350);
  });

  it("fails closed on provider errors and empty responses", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("unavailable", { status: 503 })));
    await expect(createGroqAnswer(env, "hello")).rejects.toThrow("Groq API returned 503");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [] }), { status: 200 })));
    await expect(createGroqAnswer(env, "hello")).rejects.toThrow("Groq returned an empty answer");
  });
});

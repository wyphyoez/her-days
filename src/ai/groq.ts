export interface AiEnv {
  AI_ENABLED: string;
  GROQ_MODEL: string;
  GROQ_API_KEY_1?: string;
  GROQ_API_KEY_2?: string;
  GROQ_API_KEY_3?: string;
  GROQ_API_KEY_4?: string;
  GROQ_API_KEY_5?: string;
}

const SYSTEM_PROMPT = [
  "You are Her days, a supportive menstrual-health information assistant.",
  "Reply in Burmese when the user writes Burmese; otherwise reply in the user's language.",
  "Give general educational information, not diagnosis, prescriptions, or fertility guarantees.",
  "Never claim period predictions are certain. Encourage a qualified clinician for persistent or concerning symptoms.",
  "If the user describes possible emergency symptoms such as severe bleeding, fainting, or severe sudden pain, recommend urgent medical care.",
  "Be kind, non-judgmental, concise, and privacy-conscious. Do not ask for identifying information.",
  "Do not claim to be a doctor. State uncertainty when appropriate."
].join(" ");

export async function createGroqAnswer(
  env: AiEnv,
  question: string,
  periodDates: string[] = []
): Promise<string> {
  if (env.AI_ENABLED !== "true") throw new Error("AI is disabled");
  if (question.trim().length === 0 || question.length > 500) throw new Error("Invalid question length");
  const apiKey = [env.GROQ_API_KEY_1, env.GROQ_API_KEY_2, env.GROQ_API_KEY_3, env.GROQ_API_KEY_4, env.GROQ_API_KEY_5]
    .find((key) => typeof key === "string" && key.length > 0);
  if (!apiKey) throw new Error("AI provider key is not configured");

  const history = periodDates.length
    ? "\nUser explicitly consented to share up to three recent period start dates: " + periodDates.slice(0, 3).join(", ")
    : "";
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: env.GROQ_MODEL || "openai/gpt-oss-20b",
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: question + history }
      ],
      max_tokens: 350,
      temperature: 0.3
    }),
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) {
    throw new Error(`Groq API returned ${response.status}`);
  }
  const payload = await response.json() as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  const answer = payload.choices?.[0]?.message?.content?.trim();
  if (!answer) throw new Error("Groq returned an empty answer");
  return answer.slice(0, 3500);
}

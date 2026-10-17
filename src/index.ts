import { Hono } from "hono";
import { cors } from "hono/cors";

export interface Env {
  DB: D1Database;
  APP_NAME: string;
  CORS_ORIGIN: string;
  AI_ENABLED: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  GROQ_API_KEY_1?: string;
  GROQ_API_KEY_2?: string;
  GROQ_API_KEY_3?: string;
  GROQ_API_KEY_4?: string;
  GROQ_API_KEY_5?: string;
}

const app = new Hono<{ Bindings: Env }>();

app.use("/api/*", cors({
  origin: (origin, c) => {
    const allowed = c.env.CORS_ORIGIN;
    return allowed && allowed !== "https://your-frontend.example" && origin === allowed ? origin : "";
  },
  allowHeaders: ["Authorization", "Content-Type"],
  allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"]
}));

app.get("/", (c) => c.json({ name: c.env.APP_NAME || "Her days", status: "ok" }));
app.get("/health", (c) => c.json({ ok: true, service: "her-days-api" }));

app.post("/telegram/webhook", async (c) => {
  const expected = c.env.TELEGRAM_WEBHOOK_SECRET;
  if (!expected) return c.json({ error: "Telegram webhook is not configured" }, 503);
  if (c.req.header("X-Telegram-Bot-Api-Secret-Token") !== expected) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  if (!c.env.TELEGRAM_BOT_TOKEN) return c.json({ error: "Bot token is not configured" }, 503);

  const update = await c.req.json<{
    message?: { text?: string; chat?: { id?: number }; from?: { first_name?: string } };
  }>();
  const message = update.message;
  const chatId = message?.chat?.id;
  const text = message?.text?.trim() || "";
  if (!chatId) return c.json({ ok: true });

  let reply = "Her days မှ ကြိုဆိုပါတယ်။ ရာသီစက်ဝန်းနဲ့ ကျန်းမာရေးအချက်အလက်တွေကို မှတ်တမ်းတင်ရာမှာ ကူညီပေးပါမယ်။\n\n/period — ရာသီမှတ်တမ်းအကြောင်း\n/predictions — ခန့်မှန်းချက်အကြောင်း\n/privacy — ကိုယ်ရေးအချက်အလက်";
  if (text === "/start") {
    reply = "မင်္ဂလာပါ။ Her days မှ ကြိုဆိုပါတယ်။\n\nသင့်ရဲ့ privacy ကို ဦးစားပေးပါတယ်။ AI အကူအညီကို အသုံးပြုမယ်ဆိုရင် အရင်ဆုံး /consent ကို ဖတ်ရှုပြီး သဘောတူညီချက်ပေးပါ။";
  } else if (text === "/help") {
    reply = "/start — စတင်ရန်\n/period — ရာသီမှတ်တမ်းအကြောင်း\n/predictions — ခန့်မှန်းချက်အကြောင်း\n/consent — AI data processing အကြောင်း\n/privacy — ကိုယ်ရေးအချက်အလက်";
  } else if (text === "/period") {
    reply = "ရာသီစတင်ရက်နဲ့ cycle length ကို သီးသန့် profile ထဲမှာ မှတ်တမ်းတင်နိုင်ပါတယ်။ လက်ရှိ Telegram webhook က command အကူအညီပေးတဲ့ အဆင့်ဖြစ်ပြီး authenticated profile setup ကို မပြီးသေးပါ။";
  } else if (text === "/predictions") {
    reply = "ရာသီနဲ့ မျိုးဥကြွေရက်ခန့်မှန်းချက်တွေဟာ ခန့်မှန်းချက်သာဖြစ်ပြီး contraception အဖြစ် မယုံကြည်သင့်ပါ။ Profile setup ပြီးမှ ကိုယ်ပိုင်ခန့်မှန်းချက်တွေကို ဖော်ပြပေးနိုင်ပါမယ်။";
  } else if (text === "/privacy") {
    reply = "သင့်ကျန်းမာရေးဒေတာကို မျှဝေမီ သဘောတူညီချက်လိုအပ်ပါတယ်။ အရေးကြီးသောကျန်းမာရေးဒေတာကို chat ထဲ မပို့ပါနဲ့။ Privacy policy ကို production မစတင်မီ ထည့်သွင်းရပါမယ်။";
  } else if (text === "/consent") {
    reply = "AI ကို အသုံးပြုရာတွင် သင်ပေးထားသော စာသားကို Groq ဝန်ဆောင်မှုထံ ပေးပို့နိုင်ပါတယ်။ လက်ရှိ bot က consent ကို အတည်ပြုမှတ်တမ်းတင်တဲ့ flow မပြီးသေးတဲ့အတွက် သဘောတူညီချက်ကို အလိုအလျောက် မှတ်သားမထားပါ။";
  }

  const sent = await fetch(`https://api.telegram.org/bot${c.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text: reply })
  });
  if (!sent.ok) return c.json({ error: "Telegram send failed" }, 502);
  return c.json({ ok: true });
});

app.notFound((c) => c.json({ error: "Not found" }, 404));
app.onError((error, c) => {
  console.error("Unhandled request error", error.name);
  return c.json({ error: "Internal server error" }, 500);
});

export default app;

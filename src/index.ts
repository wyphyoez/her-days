import { Hono } from "hono";
import { cors } from "hono/cors";
import { addDays, calculateCyclePredictions, daysBetween, estimateCycleLength, isIsoDate, isValidPeriodDate, isValidPeriodEndDate } from "./domain";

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

type TelegramMessage = {
  text?: string;
  chat?: { id?: number; type?: string };
  from?: { id?: number; first_name?: string };
};
type TelegramCallback = {
  id: string;
  data?: string;
  from?: { id?: number; first_name?: string };
  message?: { chat?: { id?: number; type?: string } };
};
type TelegramUpdate = { message?: TelegramMessage; callback_query?: TelegramCallback };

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

const mainKeyboard = {
  keyboard: [
    [{ text: "👤 ပရိုဖိုင်" }, { text: "🩸 ရာသီမှတ်တမ်း" }],
    [{ text: "📅 ခန့်မှန်းချက်" }, { text: "💬 အကူအညီ" }],
    [{ text: "🔒 Privacy" }, { text: "❌ ပယ်ဖျက်မယ်" }]
  ],
  resize_keyboard: true,
  is_persistent: true
};
const periodKeyboard = {
  inline_keyboard: [
    [{ text: "🩸 ယနေ့ ရာသီစတင်", callback_data: "period:today" }],
    [{ text: "📆 စတင်ရက် ထည့်မယ်", callback_data: "period:add" }],
    [{ text: "✅ ရာသီပြီးဆုံး", callback_data: "period:end" }],
    [{ text: "📚 မှတ်တမ်းကြည့်မယ်", callback_data: "period:list" }]
  ]
};
const profileKeyboard = {
  inline_keyboard: [
    [{ text: "🔄 Cycle length ပြင်မယ်", callback_data: "profile:cycle" }],
    [{ text: "🩸 Period length ပြင်မယ်", callback_data: "profile:periodLength" }],
    [{ text: "📅 နောက်ဆုံးရာသီရက် ထည့်မယ်", callback_data: "profile:lastPeriod" }]
  ]
};

async function telegram(env: Env, method: string, payload: Record<string, unknown>) {
  if (!env.TELEGRAM_BOT_TOKEN) throw new Error("Telegram bot token is not configured");
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!response.ok) throw new Error(`Telegram API returned ${response.status}`);
  return response.json();
}
async function sendMessage(env: Env, chatId: number, text: string, extra: Record<string, unknown> = {}) {
  return telegram(env, "sendMessage", { chat_id: chatId, text, ...extra });
}
async function answerCallback(env: Env, callbackId: string, text?: string) {
  return telegram(env, "answerCallbackQuery", { callback_query_id: callbackId, text });
}
async function registerBotCommands(env: Env) {
  return telegram(env, "setMyCommands", {
    commands: [
      { command: "start", description: "Bot ကို စတင်အသုံးပြုရန်" },
      { command: "help", description: "အသုံးပြုနည်း ကြည့်ရန်" },
      { command: "profile", description: "ပရိုဖိုင် ကြည့်ရန်" },
      { command: "period", description: "ရာသီမှတ်တမ်း ဖွင့်ရန်" },
      { command: "predictions", description: "ခန့်မှန်းချက် ကြည့်ရန်" },
      { command: "privacy", description: "ကိုယ်ရေးအချက်အလက် မူဝါဒ" },
      { command: "cancel", description: "လက်ရှိလုပ်ဆောင်ချက် ပယ်ဖျက်ရန်" }
    ]
  });
}
function yangonToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Yangon", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(new Date());
}
async function ensureUser(env: Env, telegramUserId: number, name?: string) {
  const id = `tg:${telegramUserId}`;
  await env.DB.prepare(
    "INSERT OR IGNORE INTO users (id, telegram_user_id, display_name) VALUES (?, ?, ?)"
  ).bind(id, String(telegramUserId), name || null).run();
  if (name) {
    await env.DB.prepare("UPDATE users SET display_name = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE telegram_user_id = ?")
      .bind(name, String(telegramUserId)).run();
  }
  return env.DB.prepare(
    "SELECT id, display_name, cycle_length_days, period_length_days, last_period_start, conversation_state FROM users WHERE telegram_user_id = ?"
  ).bind(String(telegramUserId)).first<{
    id: string; display_name: string | null; cycle_length_days: number; period_length_days: number;
    last_period_start: string | null; conversation_state: string | null;
  }>();
}
async function setState(env: Env, userId: string, state: string | null) {
  await env.DB.prepare("UPDATE users SET conversation_state = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
    .bind(state, userId).run();
}
async function profileText(env: Env, userId: string) {
  const user = await env.DB.prepare("SELECT display_name, cycle_length_days, period_length_days, last_period_start FROM users WHERE id = ?")
    .bind(userId).first<{display_name:string|null;cycle_length_days:number;period_length_days:number;last_period_start:string|null}>();
  if (!user) return "ပရိုဖိုင်ကို မဖတ်နိုင်ပါ။ နောက်မှ ထပ်ကြိုးစားပါ။";
  return `👤 သင့်ပရိုဖိုင်\nအမည်: ${user.display_name || "မသတ်မှတ်ရသေး"}\nCycle length: ${user.cycle_length_days} ရက်\nPeriod length: ${user.period_length_days} ရက်\nနောက်ဆုံးရာသီစတင်ရက်: ${user.last_period_start || "မထည့်ရသေး"}\n\nပြင်ဆင်ရန် အောက်ကရွေးချယ်မှုကို နှိပ်ပါ။`;
}
async function periodHistory(env: Env, userId: string) {
  const rows = await env.DB.prepare("SELECT start_date, end_date FROM period_logs WHERE user_id = ? ORDER BY start_date DESC LIMIT 6")
    .bind(userId).all<{start_date:string;end_date:string|null}>();
  if (!rows.results.length) return "ရာသီမှတ်တမ်း မရှိသေးပါ။ “🩸 ရာသီမှတ်တမ်း” ကိုနှိပ်ပြီး စတင်ရက်ထည့်နိုင်ပါတယ်။";
  return "🩸 နောက်ဆုံးရာသီမှတ်တမ်းများ\n" + rows.results.map((row, i) =>
    `${i + 1}. ${row.start_date}${row.end_date ? ` မှ ${row.end_date}` : " (ပြီးဆုံးရက် မထည့်ရသေး)"}`
  ).join("\n");
}
async function predictions(env: Env, userId: string) {
  const user = await env.DB.prepare("SELECT cycle_length_days, last_period_start FROM users WHERE id = ?")
    .bind(userId).first<{cycle_length_days:number;last_period_start:string|null}>();
  if (!user?.last_period_start) {
    return "ခန့်မှန်းချက်တွက်ရန် ပရိုဖိုင်ထဲမှာ နောက်ဆုံးရာသီစတင်ရက်ကို အရင်ထည့်ပါ။\\n\\n“👤 ပရိုဖိုင်” → “နောက်ဆုံးရာသီရက် ထည့်မယ်” ကိုနှိပ်ပါ။";
  }
  const history = await env.DB.prepare(
    "SELECT start_date FROM period_logs WHERE user_id = ? ORDER BY start_date DESC LIMIT 7"
  ).bind(userId).all<{start_date:string}>();
  const starts = [user.last_period_start, ...(history.results || []).map(row => row.start_date)];
  const cycleLength = estimateCycleLength(starts, user.cycle_length_days || 28);
  const estimate = calculateCyclePredictions(user.last_period_start, cycleLength);
  const { nextPeriod, ovulation, fertileStart, fertileEnd } = estimate;
  const method = new Set(starts.filter(isIsoDate)).size >= 2
    ? "မှတ်တမ်းထဲက စက်ဝန်းရက်များကို အခြေခံထားပါတယ်။"
    : "ယခင်စက်ဝန်းမှတ်တမ်း မလုံလောက်သေးလို့ ပရိုဖိုင်ရှိ cycle length ကို သုံးထားပါတယ်။";
  return `📅 သင့်ခန့်မှန်းချက်\\nတွက်ချက်ရာတွင် သုံးထားသော cycle length: ${cycleLength} ရက်\\nနောက်ရာသီစတင်နိုင်သည့်ရက်: ${nextPeriod}\\nခန့်မှန်း မျိုးဥကြွေရက်: ${ovulation}\\nခန့်မှန်း fertile window: ${fertileStart} မှ ${fertileEnd}\\n\\n${method} ဤရက်များသည် ခန့်မှန်းချက်သာဖြစ်ပြီး မမှန်နိုင်ပါ။ ကိုယ်ဝန်တားနည်းအဖြစ် မယုံကြည်ပါနှင့်။ စက်ဝန်းမမှန်ပါက ခန့်မှန်းချက် ပိုမိုမတိကျနိုင်ပါ။`;
}

async function handleUserText(env: Env, telegramUserId: number, chatId: number, name: string | undefined, text: string) {
  const user = await ensureUser(env, telegramUserId, name);
  if (!user) {
    await sendMessage(env, chatId, "ပရိုဖိုင်ကို ဖန်တီးမရပါ။ နောက်မှ ထပ်ကြိုးစားပါ။", { reply_markup: mainKeyboard });
    return;
  }
  const value = text.trim();
  const mainMenuActions = new Set([
    "/start", "/help", "/profile", "/period", "/predictions", "/privacy", "/cancel",
    "👤 ပရိုဖိုင်", "🩸 ရာသီမှတ်တမ်း", "📅 ခန့်မှန်းချက်", "💬 အကူအညီ", "🔒 Privacy", "❌ ပယ်ဖျက်မယ်"
  ]);
  // A main-menu action must cancel any pending text-input flow first.
  if (user.conversation_state && mainMenuActions.has(value)) {
    await setState(env, user.id, null);
  }
  if (user.conversation_state && !mainMenuActions.has(value)) {
    if (user.conversation_state === "profile_cycle" || user.conversation_state === "profile_period_length") {
      const number = Number(value);
      const min = user.conversation_state === "profile_cycle" ? 15 : 1;
      const max = user.conversation_state === "profile_cycle" ? 60 : 15;
      if (!Number.isInteger(number) || number < min || number > max) {
        await sendMessage(env, chatId, `ရက်အရေအတွက်ကို ${min} မှ ${max} ကြား ကိန်းပြည့်နဲ့ ထည့်ပါ။`, { reply_markup: mainKeyboard });
        return;
      }
      const column = user.conversation_state === "profile_cycle" ? "cycle_length_days" : "period_length_days";
      await env.DB.prepare(`UPDATE users SET ${column} = ?, conversation_state = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
        .bind(number, user.id).run();
      await sendMessage(env, chatId, `သိမ်းပြီးပါပြီ။ ${user.conversation_state === "profile_cycle" ? "Cycle length" : "Period length"} ကို ${number} ရက်အဖြစ် သတ်မှတ်ထားပါတယ်။`, { reply_markup: mainKeyboard });
      return;
    }
    if (user.conversation_state === "profile_lastPeriod" || user.conversation_state === "period_start") {
      if (!isValidPeriodDate(value, yangonToday())) {
        await sendMessage(env, chatId, "အတိတ် သို့မဟုတ် ယနေ့ရက်စွဲကို YYYY-MM-DD ပုံစံနဲ့ ထည့်ပါ။ ဥပမာ 2026-10-17", { reply_markup: mainKeyboard });
        return;
      }
      if (user.conversation_state === "profile_lastPeriod") {
        await env.DB.prepare("UPDATE users SET last_period_start = CASE WHEN last_period_start IS NULL OR last_period_start < ? THEN ? ELSE last_period_start END, conversation_state = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
          .bind(value, value, user.id).run();
        await env.DB.prepare("INSERT OR IGNORE INTO period_logs (id, user_id, start_date) VALUES (?, ?, ?)")
          .bind(crypto.randomUUID(), user.id, value).run();
        await sendMessage(env, chatId, `နောက်ဆုံးရာသီစတင်ရက် ${value} ကို သိမ်းပြီးပါပြီ။ ခန့်မှန်းချက်ကို စစ်ကြည့်နိုင်ပါပြီ။`, { reply_markup: mainKeyboard });
      } else {
        await env.DB.prepare("INSERT INTO period_logs (id, user_id, start_date) VALUES (?, ?, ?) ON CONFLICT(user_id,start_date) DO NOTHING")
          .bind(crypto.randomUUID(), user.id, value).run();
        await env.DB.prepare("UPDATE users SET last_period_start = CASE WHEN last_period_start IS NULL OR last_period_start < ? THEN ? ELSE last_period_start END, conversation_state = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
          .bind(value, value, user.id).run();
        await sendMessage(env, chatId, `ရာသီစတင်ရက် ${value} ကို မှတ်တမ်းတင်ပြီးပါပြီ။`, { reply_markup: mainKeyboard });
      }
      return;
    }
  }

  if (value === "/cancel" || value === "❌ ပယ်ဖျက်မယ်") {
    await setState(env, user.id, null);
    await sendMessage(env, chatId, "လက်ရှိလုပ်ဆောင်ချက်ကို ပယ်ဖျက်လိုက်ပါပြီ။ Menu ကနေ ပြန်ရွေးနိုင်ပါတယ်။", { reply_markup: mainKeyboard });
    return;
  }
  if (value === "/start" || value === "/help" || value === "💬 အကူအညီ") {
    if (value === "/start") {
      try { await registerBotCommands(env); }
      catch (error) { console.error("Telegram command menu setup failed", error instanceof Error ? error.name : "UnknownError"); }
    }
    await sendMessage(env, chatId,
      "မင်္ဂလာပါ။ Her days မှ ကြိုဆိုပါတယ်။\n\n👤 ပရိုဖိုင် — cycle နဲ့ ရာသီအချက်အလက် ပြင်ဆင်ရန်\n🩸 ရာသီမှတ်တမ်း — ရာသီစတင်/ပြီးဆုံးရက် မှတ်ရန်\n📅 ခန့်မှန်းချက် — နောက်ရာသီနဲ့ fertile window ကို ခန့်မှန်းရန်\n\nအခု MVP မှာ Profile, Period Tracking နဲ့ Predictions ကိုပဲ လုပ်ဆောင်နိုင်ပါတယ်။ AI အဖြေထုတ်ပေးမှုကို သီးခြား consent နဲ့ နောက်အဆင့်မှာ ချိတ်ဆက်ပါမယ်။",
      { reply_markup: mainKeyboard });
    return;
  }
  if (value === "👤 ပရိုဖိုင်" || value === "/profile") {
    await sendMessage(env, chatId, await profileText(env, user.id), { reply_markup: profileKeyboard });
    return;
  }
  if (value === "🩸 ရာသီမှတ်တမ်း" || value === "/period") {
    await sendMessage(env, chatId, "ရာသီမှတ်တမ်းအတွက် လုပ်ဆောင်ချက်ကို ရွေးပါ။", { reply_markup: periodKeyboard });
    return;
  }
  if (value === "📅 ခန့်မှန်းချက်" || value === "/predictions") {
    await sendMessage(env, chatId, await predictions(env, user.id), { reply_markup: mainKeyboard });
    return;
  }
  if (value === "🔒 Privacy" || value === "/privacy") {
    await sendMessage(env, chatId, "သင့်ရာသီမှတ်တမ်းကို ပရိုဖိုင်ပိုင်ရှင်အတွက်သာ သိမ်းဆည်းထားပါတယ်။ ဒီ MVP မှာ AI ဝန်ဆောင်မှုထံ ဒေတာမပို့သေးပါ။ Production မစတင်မီ data export/delete flow နဲ့ privacy policy ကို ထပ်ဖြည့်ရပါမယ်။", { reply_markup: mainKeyboard });
    return;
  }
  if (value === "💬 AI အကူအညီ") {
    await sendMessage(env, chatId, "လက်ရှိ Core MVP မှာ AI response မချိတ်ဆက်ရသေးပါ။ ယခုအချိန်မှာ ပရိုဖိုင်၊ ရာသီမှတ်တမ်းနဲ့ ခန့်မှန်းချက်ကို အသုံးပြုနိုင်ပါတယ်။ AI ကို ချိတ်ဆက်မယ့်အခါ သီးခြား consent ကို အရင်တောင်းပါမယ်။", { reply_markup: mainKeyboard });
    return;
  }
  await sendMessage(env, chatId, "နားလည်မှု မရှင်းလင်းသေးပါ။ အောက်က menu ကို အသုံးပြုပါ၊ သို့မဟုတ် “👤 ပရိုဖိုင်”, “🩸 ရာသီမှတ်တမ်း”, “📅 ခန့်မှန်းချက်” ကို ရွေးပါ။", { reply_markup: mainKeyboard });
}

async function handleCallback(env: Env, callback: TelegramCallback) {
  await answerCallback(env, callback.id);
  const telegramUserId = callback.from?.id;
  const chatId = callback.message?.chat?.id;
  if (!telegramUserId || !chatId || callback.message?.chat?.type !== "private") return;
  const user = await ensureUser(env, telegramUserId, callback.from?.first_name);
  if (!user) return;
  switch (callback.data) {
    case "profile:cycle":
      await setState(env, user.id, "profile_cycle");
      await sendMessage(env, chatId, "ပုံမှန် cycle length ဘယ်နှရက်လဲ? 15 မှ 60 ကြား ကိန်းပြည့်ထည့်ပါ။ ဥပမာ 28", { reply_markup: mainKeyboard });
      break;
    case "profile:periodLength":
      await setState(env, user.id, "profile_period_length");
      await sendMessage(env, chatId, "ရာသီလာတတ်တဲ့ရက်အရေအတွက် ဘယ်နှရက်လဲ? 1 မှ 15 ကြား ထည့်ပါ။ ဥပမာ 5", { reply_markup: mainKeyboard });
      break;
    case "profile:lastPeriod":
      await setState(env, user.id, "profile_lastPeriod");
      await sendMessage(env, chatId, "နောက်ဆုံးရာသီစတင်ရက်ကို YYYY-MM-DD ပုံစံနဲ့ ထည့်ပါ။ ဥပမာ 2026-10-01", { reply_markup: mainKeyboard });
      break;
    case "period:today": {
      const today = yangonToday();
      await env.DB.prepare("INSERT INTO period_logs (id, user_id, start_date) VALUES (?, ?, ?) ON CONFLICT(user_id,start_date) DO NOTHING")
        .bind(crypto.randomUUID(), user.id, today).run();
      await env.DB.prepare("UPDATE users SET last_period_start = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
        .bind(today, user.id).run();
      await sendMessage(env, chatId, `ယနေ့ (${today}) ကို ရာသီစတင်ရက်အဖြစ် မှတ်တမ်းတင်ပြီးပါပြီ။`, { reply_markup: mainKeyboard });
      break;
    }
    case "period:add":
      await setState(env, user.id, "period_start");
      await sendMessage(env, chatId, "ရာသီစတင်ရက်ကို YYYY-MM-DD ပုံစံနဲ့ ထည့်ပါ။ ဥပမာ 2026-10-01", { reply_markup: mainKeyboard });
      break;
    case "period:end": {
      const open = await env.DB.prepare("SELECT id, start_date FROM period_logs WHERE user_id = ? AND end_date IS NULL ORDER BY start_date DESC LIMIT 1")
        .bind(user.id).first<{id:string;start_date:string}>();
      if (!open) {
        await sendMessage(env, chatId, "ပြီးဆုံးရက်ထည့်ရန် မပြီးသေးတဲ့ ရာသီမှတ်တမ်း မရှိပါ။", { reply_markup: mainKeyboard });
        break;
      }
      const today = yangonToday();
      if (!isValidPeriodEndDate(open.start_date, today, today)) {
        await sendMessage(env, chatId, "စတင်ရက်နဲ့ ပြီးဆုံးရက်ကို စစ်ဆေးမရပါ။ ရက်စွဲအချက်အလက်ကို ပြန်စစ်ပါ။", { reply_markup: mainKeyboard });
        break;
      }
      await env.DB.prepare("UPDATE period_logs SET end_date = ? WHERE id = ? AND user_id = ?")
        .bind(today, open.id, user.id).run();
      await sendMessage(env, chatId, `ရာသီပြီးဆုံးရက် ${today} ကို မှတ်တမ်းတင်ပြီးပါပြီ။`, { reply_markup: mainKeyboard });
      break;
    }
    case "period:list":
      await sendMessage(env, chatId, await periodHistory(env, user.id), { reply_markup: mainKeyboard });
      break;
    default:
      await sendMessage(env, chatId, "ဒီရွေးချယ်မှုကို မသိပါ။ Menu မှ ပြန်ရွေးပါ။", { reply_markup: mainKeyboard });
  }
}

app.post("/telegram/webhook", async (c) => {
  const expected = c.env.TELEGRAM_WEBHOOK_SECRET;
  if (!expected) return c.json({ error: "Telegram webhook is not configured" }, 503);
  if (c.req.header("X-Telegram-Bot-Api-Secret-Token") !== expected) return c.json({ error: "Unauthorized" }, 401);
  if (!c.env.TELEGRAM_BOT_TOKEN) return c.json({ error: "Bot token is not configured" }, 503);

  try {
    const update = await c.req.json<TelegramUpdate>();
    if (update.callback_query) {
      await handleCallback(c.env, update.callback_query);
      return c.json({ ok: true });
    }
    const message = update.message;
    const chatId = message?.chat?.id;
    const telegramUserId = message?.from?.id;
    const text = message?.text?.trim();
    if (!chatId || !telegramUserId || !text) return c.json({ ok: true });
    if (message?.chat?.type !== "private") {
      await sendMessage(c.env, chatId, "ကိုယ်ရေးကျန်းမာရေးအချက်အလက်ကို ကာကွယ်ရန် Her days ကို private chat မှာသာ အသုံးပြုပါ။");
      return c.json({ ok: true });
    }
    await handleUserText(c.env, telegramUserId, chatId, message.from?.first_name, text);
    return c.json({ ok: true });
  } catch (error) {
    console.error("Telegram webhook processing failed", error instanceof Error ? error.name : "UnknownError");
    return c.json({ error: "Webhook processing failed" }, 500);
  }
});

app.notFound((c) => c.json({ error: "Not found" }, 404));
app.onError((error, c) => {
  console.error("Unhandled request error", error.name);
  return c.json({ error: "Internal server error" }, 500);
});

export default app;

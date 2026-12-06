import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { addDays, calculateCyclePredictions, daysBetween, estimateCycleLength, isIsoDate, isValidPeriodDate, isValidPeriodEndDate } from "./domain/cycle";
import { createGroqAnswer } from "./ai/groq";
import { getPredictedNextPeriodStart, isUpcomingReminderDue } from "./partner-reminders";

export interface Env {
  DB: D1Database;
  APP_NAME: string;
  CORS_ORIGIN: string;
  AI_ENABLED: string;
  GROQ_MODEL: string;
  AUTH_BOOTSTRAP_SECRET?: string;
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

type AppContext = Context<{ Bindings: Env }>;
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

function mainKeyboardFor(gender?: string | null) {
  const keyboard = gender === "female"
    ? [
        [{ text: "👤 ပရိုဖိုင်", style: "primary" }, { text: "🩸 ရာသီမှတ်တမ်း", style: "success" }],
        [{ text: "📅 ခန့်မှန်းချက်", style: "success" }, { text: "💬 အကူအညီ", style: "primary" }],
        [{ text: "💞 ပါတနာ", style: "success" }, { text: "🤖 AI Agent", style: "primary" }],
        [{ text: "🔒 Privacy", style: "primary" }, { text: "❌ ပယ်ဖျက်မယ်", style: "danger" }]
      ]
    : [
        [{ text: "👤 ပရိုဖိုင်", style: "primary" }, { text: "💞 ပါတနာ", style: "success" }],
        [{ text: "💬 အကူအညီ", style: "primary" }, { text: "🤖 AI Agent", style: "primary" }],
        [{ text: "🔔 Partner Reminder", style: "success" }],
        [{ text: "🔒 Privacy", style: "primary" }, { text: "❌ ပယ်ဖျက်မယ်", style: "danger" }]
      ];
  return { keyboard, resize_keyboard: true, is_persistent: true };
}
const periodKeyboard = {
  inline_keyboard: [
    [{ text: "🩸 ယနေ့ ရာသီစတင်", callback_data: "period:today", style: "success" }],
    [{ text: "📆 စတင်ရက် ထည့်မယ်", callback_data: "period:add", style: "primary" }],
    [{ text: "✅ ရာသီပြီးဆုံး", callback_data: "period:end", style: "success" }],
    [{ text: "📚 မှတ်တမ်းကြည့်မယ်", callback_data: "period:list", style: "primary" }]
  ]
};
const profileKeyboard = {
  inline_keyboard: [
    [{ text: "🔄 Cycle length ပြင်မယ်", callback_data: "profile:cycle", style: "primary" }],
    [{ text: "🩸 Period length ပြင်မယ်", callback_data: "profile:periodLength", style: "primary" }],
    [{ text: "📅 နောက်ဆုံးရာသီရက် ထည့်မယ်", callback_data: "profile:lastPeriod", style: "success" }]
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
  const result: unknown = await response.json();
  if (isPlainObject(result) && result.ok === false) throw new Error("Telegram API rejected the request");
  return result;
}
async function sendMessage(env: Env, chatId: number, text: string, extra: Record<string, unknown> = {}) {
  return telegram(env, "sendMessage", { chat_id: chatId, text, ...extra });
}
async function answerCallback(env: Env, callbackId: string, text?: string) {
  return telegram(env, "answerCallbackQuery", { callback_query_id: callbackId, text });
}
async function registerBotCommands(env: Env, chatId: number, gender: string | null) {
  const commonCommands = [
    { command: "start", description: "Bot ကို စတင်အသုံးပြုရန်" },
    { command: "help", description: "အသုံးပြုနည်း ကြည့်ရန်" },
    { command: "profile", description: "ပရိုဖိုင် ကြည့်ရန်" },
    { command: "privacy", description: "ကိုယ်ရေးအချက်အလက် မူဝါဒ" },
    { command: "ai", description: "AI အကူအညီ ဖွင့်ရန်" },
    { command: "ai_off", description: "AI ကို ပိတ်ရန်" },
    { command: "partner_reminders", description: "ပါတနာသတိပေးချက် ဖွင့်ရန်" },
    { command: "partner_reminders_off", description: "ပါတနာသတိပေးချက် ပိတ်ရန်" },
    { command: "cancel", description: "လက်ရှိလုပ်ဆောင်ချက် ပယ်ဖျက်ရန်" }
  ];
  const commands = gender === "female"
    ? [...commonCommands, { command: "period", description: "ရာသီမှတ်တမ်း ဖွင့်ရန်" }, { command: "predictions", description: "ခန့်မှန်းချက် ကြည့်ရန်" }]
    : commonCommands;
  await Promise.all([
    telegram(env, "setMyCommands", { commands, scope: { type: "chat", chat_id: chatId } }),
    telegram(env, "setChatMenuButton", {
      chat_id: chatId,
      menu_button: {
        type: "web_app",
        text: "Her days",
        web_app: { url: "https://her-days-mini-app.pages.dev" }
      }
    })
  ]);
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
    "SELECT id, display_name, cycle_length_days, period_length_days, last_period_start, conversation_state, gender FROM users WHERE telegram_user_id = ?"
  ).bind(String(telegramUserId)).first<{
    id: string; display_name: string | null; cycle_length_days: number; period_length_days: number;
    last_period_start: string | null; conversation_state: string | null; gender: string | null;
  }>();
}
async function setState(env: Env, userId: string, state: string | null) {
  await env.DB.prepare("UPDATE users SET conversation_state = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
    .bind(state, userId).run();
}
async function profileText(env: Env, userId: string) {
  const user = await env.DB.prepare("SELECT display_name, gender, cycle_length_days, period_length_days, last_period_start FROM users WHERE id = ?")
    .bind(userId).first<{display_name:string|null;gender:string|null;cycle_length_days:number;period_length_days:number;last_period_start:string|null}>();
  if (!user) return "ပရိုဖိုင်ကို မဖတ်နိုင်ပါ။ နောက်မှ ထပ်ကြိုးစားပါ။";
  if (user.gender !== "female") {
    return `👤 သင့်ပရိုဖိုင်\nအမည်: ${user.display_name || "မသတ်မှတ်ရသေး"}\nအသုံးပြုမှုပုံစံ: ${user.gender === "male" ? "Male — Partner care" : "မသတ်မှတ်ရသေး"}\n\nပါတနာချိတ်ဆက်မှုနဲ့ ခွင့်ပြုထားသော မျှဝေမှုများကို Mini App မှာ စီမံနိုင်ပါတယ်။`;
  }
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

async function sendPartnerReminder(env: Env, linkId: string, telegramUserId: string, type: "upcoming" | "started", eventDate: string) {
  const now = new Date().toISOString();
  try {
    const claim = await env.DB.prepare(
      "INSERT INTO partner_reminder_deliveries (link_id, reminder_type, event_date, status, created_at) VALUES (?, ?, ?, 'pending', ?) ON CONFLICT(link_id, reminder_type, event_date) DO UPDATE SET status = 'pending', created_at = excluded.created_at WHERE partner_reminder_deliveries.status = 'pending' AND partner_reminder_deliveries.created_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-10 minutes')"
    ).bind(linkId, type, eventDate, now).run();
    if (!claim.meta.changes) return;
    const chatId = Number(telegramUserId);
    if (!Number.isSafeInteger(chatId) || chatId <= 0) throw new Error("Invalid partner Telegram ID");
    const message = type === "upcoming"
      ? "🌸 သင့်ပါတနာ၏ ရာသီလာနိုင်သည့်ရက် မနက်ဖြန်ဖြစ်နိုင်ပါတယ်။ ဒါဟာ ခန့်မှန်းချက်သာဖြစ်ပြီး အတိအကျ မဟုတ်နိုင်ပါ။"
      : `🌸 သင့်ပါတနာက ရာသီစတင်ရက် ${eventDate} ကို Her days မှာ မှတ်တမ်းတင်လိုက်ပါတယ်။`;
    await sendMessage(env, chatId, message);
    await env.DB.prepare("UPDATE partner_reminder_deliveries SET status = 'sent', sent_at = ? WHERE link_id = ? AND reminder_type = ? AND event_date = ?")
      .bind(now, linkId, type, eventDate).run();
  } catch (error) {
    await env.DB.prepare("DELETE FROM partner_reminder_deliveries WHERE link_id = ? AND reminder_type = ? AND event_date = ? AND status = 'pending'")
      .bind(linkId, type, eventDate).run().catch(() => undefined);
    console.error("Partner reminder delivery failed", error instanceof Error ? error.name : "UnknownError");
  }
}

async function notifyPartnerPeriodStarted(env: Env, ownerUserId: string, startDate: string) {
  // Notify when a period-start record is newly created, even if the user enters a past start date.
  // Call sites are gated on a newly inserted record to avoid notifications for duplicate entries.
  try {
    const links = await env.DB.prepare(
      "SELECT p.id AS link_id, partner.telegram_user_id AS partner_telegram_user_id FROM partner_links p JOIN users partner ON partner.id = p.partner_user_id WHERE p.owner_user_id = ? AND p.status = 'accepted' AND p.share_period_data = 1 AND p.partner_reminders_allowed = 1 AND p.remind_started = 1 AND partner.telegram_user_id IS NOT NULL"
    ).bind(ownerUserId).all<{link_id:string;partner_telegram_user_id:string}>();
    for (const link of links.results) await sendPartnerReminder(env, link.link_id, link.partner_telegram_user_id, "started", startDate);
  } catch (error) {
    console.error("Partner period-start notification failed", error instanceof Error ? error.name : "UnknownError");
  }
}

async function sendUpcomingPartnerReminders(env: Env) {
  const today = yangonToday();
  const links = await env.DB.prepare(
    "SELECT p.id AS link_id, p.owner_user_id, owner.last_period_start, owner.cycle_length_days, partner.telegram_user_id AS partner_telegram_user_id FROM partner_links p JOIN users owner ON owner.id = p.owner_user_id JOIN users partner ON partner.id = p.partner_user_id WHERE p.status = 'accepted' AND p.share_period_data = 1 AND p.partner_reminders_allowed = 1 AND p.remind_upcoming = 1 AND partner.telegram_user_id IS NOT NULL AND owner.last_period_start IS NOT NULL"
  ).all<{link_id:string;owner_user_id:string;last_period_start:string;cycle_length_days:number;partner_telegram_user_id:string}>();
  for (const link of links.results) {
    try {
      const history = await env.DB.prepare("SELECT start_date FROM period_logs WHERE user_id = ? ORDER BY start_date DESC LIMIT 7").bind(link.owner_user_id).all<{start_date:string}>();
      const nextStart = getPredictedNextPeriodStart(link.last_period_start, link.cycle_length_days, history.results.map(row => row.start_date));
      if (nextStart && isUpcomingReminderDue(today, nextStart)) await sendPartnerReminder(env, link.link_id, link.partner_telegram_user_id, "upcoming", nextStart);
    } catch (error) {
      console.error("Upcoming partner reminder failed", error instanceof Error ? error.name : "UnknownError");
    }
  }
}

async function handleUserText(env: Env, telegramUserId: number, chatId: number, name: string | undefined, text: string) {
  const user = await ensureUser(env, telegramUserId, name);
  if (!user) {
    await sendMessage(env, chatId, "ပရိုဖိုင်ကို ဖန်တီးမရပါ။ နောက်မှ ထပ်ကြိုးစားပါ။", { reply_markup: mainKeyboardFor(null) });
    return;
  }
  const value = text.trim();
  const mainMenuActions = new Set([
    "/start", "/help", "/profile", "/period", "/predictions", "/privacy", "/cancel", "/ai", "/ai_off", "/partner_reminders", "/partner_reminders_off",
    "👤 ပရိုဖိုင်", "🩸 ရာသီမှတ်တမ်း", "📅 ခန့်မှန်းချက်", "💬 အကူအညီ", "🔒 Privacy", "❌ ပယ်ဖျက်မယ်", "🤖 AI Agent", "💞 ပါတနာ", "🔔 Partner Reminder"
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
        await sendMessage(env, chatId, `ရက်အရေအတွက်ကို ${min} မှ ${max} ကြား ကိန်းပြည့်နဲ့ ထည့်ပါ။`, { reply_markup: mainKeyboardFor(user.gender) });
        return;
      }
      const column = user.conversation_state === "profile_cycle" ? "cycle_length_days" : "period_length_days";
      await env.DB.prepare(`UPDATE users SET ${column} = ?, conversation_state = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
        .bind(number, user.id).run();
      await sendMessage(env, chatId, `သိမ်းပြီးပါပြီ။ ${user.conversation_state === "profile_cycle" ? "Cycle length" : "Period length"} ကို ${number} ရက်အဖြစ် သတ်မှတ်ထားပါတယ်။`, { reply_markup: mainKeyboardFor(user.gender) });
      return;
    }
    if (user.conversation_state === "profile_lastPeriod" || user.conversation_state === "period_start") {
      if (!isValidPeriodDate(value, yangonToday())) {
        await sendMessage(env, chatId, "အတိတ် သို့မဟုတ် ယနေ့ရက်စွဲကို YYYY-MM-DD ပုံစံနဲ့ ထည့်ပါ။ ဥပမာ 2026-10-17", { reply_markup: mainKeyboardFor(user.gender) });
        return;
      }
      if (user.conversation_state === "profile_lastPeriod") {
        await env.DB.prepare("UPDATE users SET last_period_start = CASE WHEN last_period_start IS NULL OR last_period_start < ? THEN ? ELSE last_period_start END, conversation_state = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
          .bind(value, value, user.id).run();
        const inserted = await env.DB.prepare("INSERT OR IGNORE INTO period_logs (id, user_id, start_date) VALUES (?, ?, ?)")
          .bind(crypto.randomUUID(), user.id, value).run();
        if (inserted.meta.changes) await notifyPartnerPeriodStarted(env, user.id, value);
        await sendMessage(env, chatId, `နောက်ဆုံးရာသီစတင်ရက် ${value} ကို သိမ်းပြီးပါပြီ။ ခန့်မှန်းချက်ကို စစ်ကြည့်နိုင်ပါပြီ။`, { reply_markup: mainKeyboardFor(user.gender) });
      } else {
        const inserted = await env.DB.prepare("INSERT INTO period_logs (id, user_id, start_date) VALUES (?, ?, ?) ON CONFLICT(user_id,start_date) DO NOTHING")
          .bind(crypto.randomUUID(), user.id, value).run();
        if (inserted.meta.changes) await notifyPartnerPeriodStarted(env, user.id, value);
        await env.DB.prepare("UPDATE users SET last_period_start = CASE WHEN last_period_start IS NULL OR last_period_start < ? THEN ? ELSE last_period_start END, conversation_state = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
          .bind(value, value, user.id).run();
        await sendMessage(env, chatId, `ရာသီစတင်ရက် ${value} ကို မှတ်တမ်းတင်ပြီးပါပြီ။`, { reply_markup: mainKeyboardFor(user.gender) });
      }
      return;
    }
  }

  if (value === "💞 ပါတနာ") {
    await sendMessage(env, chatId, "💞 Partner ချိတ်ဆက်မှု၊ မျှဝေခွင့်နှင့် Reminder consent ကို Mini App ရဲ့ Partner နေရာမှာ စီမံနိုင်ပါတယ်။", { reply_markup: mainKeyboardFor(user.gender) });
    return;
  }
  if (value === "🔔 Partner Reminder") {
    await sendMessage(env, chatId, "Partner Reminder ကို စီမံရန် /partner_reminders ပို့ပါ။ ပို့မည့်အချက်အလက်အတွက် ပါတနာ၏ သဘောတူညီချက် လိုအပ်ပါတယ်။", { reply_markup: mainKeyboardFor(user.gender) });
    return;
  }
  if (user.gender !== "female" && ["/period", "/predictions", "🩸 ရာသီမှတ်တမ်း", "📅 ခန့်မှန်းချက်"].includes(value)) {
    await sendMessage(env, chatId, "ဒီလုပ်ဆောင်ချက်က Female profile အတွက်ပါ။ Partner ချိတ်ဆက်မှုနဲ့ ခွင့်ပြုထားတဲ့ အချက်အလက်များကို Mini App မှာ ကြည့်နိုင်ပါတယ်။", { reply_markup: mainKeyboardFor(user.gender) });
    return;
  }
  if (value === "/ai" || value === "🤖 AI Agent") {
    await sendMessage(env, chatId, "🤖 Her days AI Agent\\n\\nAI ကို အသုံးပြုရန် သဘောတူညီချက်လိုအပ်ပါတယ်။ သင်ပို့တဲ့မေးခွန်းကို Groq AI ဆီ ပို့မယ်။ ပုံမှန်ရွေးချယ်မှုမှာ ရာသီမှတ်တမ်းကို မပို့ပါ။ မှတ်တမ်းကို မျှဝေလိုပါက သီးခြားခွင့်ပြုနိုင်ပါတယ်။ AI သည် ဆရာဝန်အစားမဟုတ်ပါ။", { reply_markup: { inline_keyboard: [[{ text: "✅ AI Chat သာ ဖွင့်မယ်", callback_data: "ai:consent_chat", style: "success" }], [{ text: "🩸 နောက်ဆုံးရာသီရက် ၃ ခုပါ မျှဝေမယ်", callback_data: "ai:consent_history", style: "primary" }], [{ text: "မဖွင့်တော့ပါ", callback_data: "ai:decline", style: "danger" }]] } });
    return;
  }
  if (value === "/partner_reminders_off") {
    await env.DB.prepare("UPDATE partner_links SET remind_upcoming = 0, remind_started = 0, partner_reminders_allowed = 0, reminder_consent_requested_at = NULL WHERE owner_user_id = ? OR partner_user_id = ?").bind(user.id, user.id).run();
    await sendMessage(env, chatId, "ပါတနာသတိပေးချက်များကို ပိတ်လိုက်ပါပြီ။ ထပ်ဖွင့်လိုပါက /partner_reminders ကို ပို့ပါ။", { reply_markup: mainKeyboardFor(user.gender) });
    return;
  }
  if (value === "/partner_reminders") {
    const links = await env.DB.prepare("SELECT p.id, partner.display_name AS partner_name, p.partner_reminders_allowed FROM partner_links p JOIN users partner ON partner.id = p.partner_user_id WHERE p.owner_user_id = ? AND p.status = 'accepted' AND p.share_period_data = 1 ORDER BY p.created_at DESC LIMIT 10").bind(user.id).all<{id:string;partner_name:string|null;partner_reminders_allowed:number}>();
    if (!links.results.length) {
      await sendMessage(env, chatId, "သတိပေးချက်ဖွင့်ရန် လက်ခံပြီးသား Partner link တစ်ခုနဲ့ period data sharing ခွင့်ပြုချက် လိုအပ်ပါတယ်။ Mini App ရဲ့ Partner setting မှာ အရင်ဖွင့်ပါ။", { reply_markup: mainKeyboardFor(user.gender) });
      return;
    }
    await sendMessage(env, chatId, "ပါတနာထံ သတိပေးချက်ပို့ရန် တောင်းဆိုပါ။ ပါတနာက ကိုယ်တိုင်ခွင့်ပြုပြီးမှသာ ပို့ပါမယ်။ ရာသီလာခါနီး ခန့်မှန်းချက်နဲ့ ရာသီစတင်ကြောင်း အသိပေးချက် နှစ်မျိုးလုံး ပါဝင်ပါတယ်။",
      { reply_markup: { inline_keyboard: links.results.map(link => [{ text: (link.partner_name || "ပါတနာ") + (link.partner_reminders_allowed ? " — ဖွင့်ထားသည်" : " — သဘောတူညီချက် တောင်းမယ်"), callback_data: "partner:request:" + link.id }]) } });
    return;
  }
  if (value === "/ai_off") {
    await env.DB.prepare("UPDATE ai_consents SET ai_enabled = 0, share_period_history = 0, revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE user_id = ?").bind(user.id).run();
    await sendMessage(env, chatId, "AI ကို ပိတ်လိုက်ပါပြီ။ ရာသီမှတ်တမ်းကို AI ဆီ မပို့တော့ပါ။", { reply_markup: mainKeyboardFor(user.gender) });
    return;
  }
  if (value === "/cancel" || value === "❌ ပယ်ဖျက်မယ်") {
    await setState(env, user.id, null);
    await sendMessage(env, chatId, "လက်ရှိလုပ်ဆောင်ချက်ကို ပယ်ဖျက်လိုက်ပါပြီ။ Menu ကနေ ပြန်ရွေးနိုင်ပါတယ်။", { reply_markup: mainKeyboardFor(user.gender) });
    return;
  }
  if (value === "/start" || value === "/help" || value === "💬 အကူအညီ") {
    if (value === "/start") {
      try { await registerBotCommands(env, chatId, user.gender); }
      catch (error) { console.error("Telegram command menu setup failed", error instanceof Error ? error.name : "UnknownError"); }
    }
    await sendMessage(env, chatId,
      "မင်္ဂလာပါ။ Her days မှ ကြိုဆိုပါတယ်။\n\n👤 ပရိုဖိုင် — cycle နဲ့ ရာသီအချက်အလက် ပြင်ဆင်ရန်\n🩸 ရာသီမှတ်တမ်း — ရာသီစတင်/ပြီးဆုံးရက် မှတ်ရန်\n📅 ခန့်မှန်းချက် — နောက်ရာသီနဲ့ fertile window ကို ခန့်မှန်းရန်\n\nProfile, Period Tracking, Predictions နဲ့ သီးခြားသဘောတူညီချက်ပေးပြီး အသုံးပြုနိုင်တဲ့ AI Agent ကို အသုံးပြုနိုင်ပါတယ်။",
      { reply_markup: mainKeyboardFor(user.gender) });
    return;
  }
  if (value === "👤 ပရိုဖိုင်" || value === "/profile") {
    await sendMessage(env, chatId, await profileText(env, user.id), { reply_markup: user.gender === "female" ? profileKeyboard : { inline_keyboard: [[{ text: "💞 Mini App ဖွင့်ရန်", web_app: { url: "https://her-days-mini-app.pages.dev" } }]] } });
    return;
  }
  if (value === "🩸 ရာသီမှတ်တမ်း" || value === "/period") {
    await sendMessage(env, chatId, "ရာသီမှတ်တမ်းအတွက် လုပ်ဆောင်ချက်ကို ရွေးပါ။", { reply_markup: periodKeyboard });
    return;
  }
  if (value === "📅 ခန့်မှန်းချက်" || value === "/predictions") {
    await sendMessage(env, chatId, await predictions(env, user.id), { reply_markup: mainKeyboardFor(user.gender) });
    return;
  }
  if (value === "🔒 Privacy" || value === "/privacy") {
    await sendMessage(env, chatId, "သင့်ရာသီမှတ်တမ်းကို မျှဝေခွင့်မပေးမချင်း AI ဆီ မပို့ပါ။ AI အသုံးပြုမှုကို /ai မှာ သဘောတူနိုင်ပြီး /ai_off နဲ့ အချိန်မရွေး ပိတ်နိုင်ပါတယ်။", { reply_markup: mainKeyboardFor(user.gender) });
    return;
  }
  if (value === "💬 အကူအညီ") {
    await sendMessage(env, chatId, "AI Agent ကို စတင်ရန် /ai ကို ပို့ပါ။ AI ကို ပိတ်ရန် /ai_off ကို ပို့နိုင်ပါတယ်။", { reply_markup: mainKeyboardFor(user.gender) });
    return;
  }
  const consent = await env.DB.prepare("SELECT ai_enabled, share_period_history FROM ai_consents WHERE user_id = ?").bind(user.id).first<{ ai_enabled: number; share_period_history: number }>();
  if (consent?.ai_enabled === 1) {
    if (env.AI_ENABLED !== "true") {
      await sendMessage(env, chatId, "AI ကို server ဘက်မှာ ယာယီပိတ်ထားပါတယ်။ သင့်မေးခွန်းနဲ့ မှတ်တမ်းကို AI ဆီ မပို့ထားပါ။", { reply_markup: mainKeyboardFor(user.gender) });
      return;
    }
    if (value.length > 500) {
      await sendMessage(env, chatId, "မေးခွန်းကို စာလုံး ၅၀၀ အတွင်း တိုတိုရေးပေးပါ။", { reply_markup: mainKeyboardFor(user.gender) });
      return;
    }
    const keyConfigured = [env.GROQ_API_KEY_1, env.GROQ_API_KEY_2, env.GROQ_API_KEY_3, env.GROQ_API_KEY_4, env.GROQ_API_KEY_5].some(key => typeof key === "string" && key.length > 0);
    if (!keyConfigured) {
      await sendMessage(env, chatId, "AI ဝန်ဆောင်မှုကို မပြင်ဆင်ရသေးပါ။ နောက်မှ ထပ်ကြိုးစားပါ။", { reply_markup: mainKeyboardFor(user.gender) });
      return;
    }
    const usage = await env.DB.prepare("INSERT INTO ai_usage (user_id, usage_date, request_count) VALUES (?, ?, 1) ON CONFLICT(user_id, usage_date) DO UPDATE SET request_count = request_count + 1 WHERE request_count < 10").bind(user.id, yangonToday()).run();
    if (!usage.meta.changes) {
      await sendMessage(env, chatId, "ဒီနေ့ AI မေးခွန်း ၁၀ ကြိမ် အသုံးပြုပြီးပါပြီ။ မနက်ဖြန် ပြန်မေးနိုင်ပါတယ်။", { reply_markup: mainKeyboardFor(user.gender) });
      return;
    }
    let periodDates: string[] = [];
    if (consent.share_period_history === 1) {
      const rows = await env.DB.prepare("SELECT start_date FROM period_logs WHERE user_id = ? ORDER BY start_date DESC LIMIT 3").bind(user.id).all<{ start_date: string }>();
      periodDates = rows.results.map(row => row.start_date);
    }
    try {
      const answer = await createGroqAnswer(env, value, periodDates);
      await sendMessage(env, chatId, answer, { reply_markup: mainKeyboardFor(user.gender) });
    } catch (error) {
      console.error("AI request failed", error instanceof Error ? error.name : "UnknownError");
      await sendMessage(env, chatId, "AI အဖြေကို ယခုမရနိုင်သေးပါ။ နောက်မှ ထပ်ကြိုးစားပါ။", { reply_markup: mainKeyboardFor(user.gender) });
    }
    return;
  }
  await sendMessage(env, chatId, "နားလည်မှု မရှင်းလင်းသေးပါ။ အောက်က menu ကို အသုံးပြုပါ၊ သို့မဟုတ် “👤 ပရိုဖိုင်”, “🩸 ရာသီမှတ်တမ်း”, “📅 ခန့်မှန်းချက်” ကို ရွေးပါ။", { reply_markup: mainKeyboardFor(user.gender) });
}

async function handleCallback(env: Env, callback: TelegramCallback) {
  await answerCallback(env, callback.id);
  const telegramUserId = callback.from?.id;
  const chatId = callback.message?.chat?.id;
  if (!telegramUserId || !chatId || callback.message?.chat?.type !== "private") return;
  const user = await ensureUser(env, telegramUserId, callback.from?.first_name);
  if (!user) return;

  const requestReminder = /^partner:request:([0-9a-f-]{36})$/i.exec(callback.data || "");
  if (requestReminder) {
    const link = await env.DB.prepare("SELECT p.id, p.partner_reminders_allowed, partner.telegram_user_id AS partner_telegram_user_id FROM partner_links p JOIN users partner ON partner.id = p.partner_user_id WHERE p.id = ? AND p.owner_user_id = ? AND p.status = 'accepted' AND p.share_period_data = 1").bind(requestReminder[1], user.id).first<{id:string;partner_reminders_allowed:number;partner_telegram_user_id:string|null}>();
    if (!link || !link.partner_telegram_user_id) {
      await sendMessage(env, chatId, "Partner link သို့မဟုတ် Telegram chat မရနိုင်ပါ။ ပါတနာက @OurHerdaysbot ကို အရင်ဖွင့်ပြီး /start ပို့ထားရပါမယ်။", { reply_markup: mainKeyboardFor(user.gender) });
      return;
    }
    if (link.partner_reminders_allowed === 1) {
      await sendMessage(env, chatId, "ဒီပါတနာက သတိပေးချက်ကို ခွင့်ပြုပြီးသားပါ။ ပိတ်ရန် /partner_reminders_off ကို ပို့ပါ။", { reply_markup: mainKeyboardFor(user.gender) });
      return;
    }
    await env.DB.prepare("UPDATE partner_links SET remind_upcoming = 1, remind_started = 1, reminder_consent_requested_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND owner_user_id = ? AND status = 'accepted' AND share_period_data = 1").bind(link.id, user.id).run();
    try {
      await sendMessage(env, Number(link.partner_telegram_user_id), "💛 သင့်ပါတနာက Her days မှာ ရာသီလာခါနီး ခန့်မှန်းသတိပေးချက်နဲ့ ရာသီစတင်ကြောင်း အသိပေးချက်တွေကို သင့်ဆီပို့ဖို့ ခွင့်ပြုချက်တောင်းထားပါတယ်။ ခွင့်ပြုမှသာ ဒီသတိပေးချက်တွေ ပို့ပါမယ်။",
        { reply_markup: { inline_keyboard: [[{text:"✅ သဘောတူမယ်",callback_data:"partner:consent:"+link.id,style:"success"}],[{text:"မသဘောတူပါ",callback_data:"partner:decline:"+link.id,style:"danger"}]] } });
      await sendMessage(env, chatId, "ပါတနာထံ ခွင့်ပြုချက်တောင်းစာ ပို့ပြီးပါပြီ။ ပါတနာက သဘောတူမှသာ သတိပေးချက် စတင်ပို့ပါမယ်။", { reply_markup: mainKeyboardFor(user.gender) });
    } catch {
      await sendMessage(env, chatId, "ပါတနာထံ Telegram စာမပို့နိုင်ပါ။ ပါတနာက @OurHerdaysbot ကို ဖွင့်ပြီး /start ပို့ထားကြောင်း စစ်ပါ။", { reply_markup: mainKeyboardFor(user.gender) });
    }
    return;
  }

  const consentReminder = /^partner:(consent|decline):([0-9a-f-]{36})$/i.exec(callback.data || "");
  if (consentReminder) {
    const link = await env.DB.prepare("SELECT p.id, p.owner_user_id, owner.telegram_user_id AS owner_telegram_user_id FROM partner_links p JOIN users owner ON owner.id = p.owner_user_id WHERE p.id = ? AND p.partner_user_id = ? AND p.status = 'accepted' AND p.share_period_data = 1 AND p.reminder_consent_requested_at IS NOT NULL").bind(consentReminder[2], user.id).first<{id:string;owner_user_id:string;owner_telegram_user_id:string|null}>();
    if (!link) {
      await sendMessage(env, chatId, "ဒီသတိပေးချက်တောင်းဆိုမှု မရှိတော့ပါ၊ သို့မဟုတ် period data sharing ခွင့်ပြုချက် မရှိပါ။", { reply_markup: mainKeyboardFor(user.gender) });
      return;
    }
    if (consentReminder[1] === "consent") {
      await env.DB.prepare("UPDATE partner_links SET partner_reminders_allowed = 1, partner_reminders_consented_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), reminder_consent_requested_at = NULL WHERE id = ? AND partner_user_id = ?").bind(link.id, user.id).run();
      await sendMessage(env, chatId, "သဘောတူညီချက်ကို သိမ်းပြီးပါပြီ။ ရာသီလာခါနီးနဲ့ ရာသီစတင်ချိန် သတိပေးချက်တွေကို ပို့ပါမယ်။ ပိတ်ရန် /partner_reminders_off ကို ပို့နိုင်ပါတယ်။", { reply_markup: mainKeyboardFor(user.gender) });
      if (link.owner_telegram_user_id) await sendMessage(env, Number(link.owner_telegram_user_id), "ပါတနာက သတိပေးချက်ပို့ရန် ခွင့်ပြုပြီးပါပြီ။", { reply_markup: mainKeyboardFor(user.gender) }).catch(() => undefined);
    } else {
      await env.DB.prepare("UPDATE partner_links SET partner_reminders_allowed = 0, remind_upcoming = 0, remind_started = 0, reminder_consent_requested_at = NULL WHERE id = ? AND partner_user_id = ?").bind(link.id, user.id).run();
      await sendMessage(env, chatId, "သတိပေးချက်ကို မဖွင့်ထားပါ။ သင့်ပါတနာထံ သတိပေးချက် မပို့ပါ။", { reply_markup: mainKeyboardFor(user.gender) });
      if (link.owner_telegram_user_id) await sendMessage(env, Number(link.owner_telegram_user_id), "ပါတနာက သတိပေးချက်ကို ခွင့်မပြုထားပါ။ သတိပေးချက် မပို့ပါ။", { reply_markup: mainKeyboardFor(user.gender) }).catch(() => undefined);
    }
    return;
  }

  if (user.gender !== "female" && /^(period:|profile:(cycle|periodLength|lastPeriod))/.test(callback.data || "")) {
    await sendMessage(env, chatId, "ဒီလုပ်ဆောင်ချက်က Female profile အတွက်ပါ။ Partner ဆိုင်ရာလုပ်ဆောင်ချက်များကို Mini App မှာ အသုံးပြုနိုင်ပါတယ်။", { reply_markup: mainKeyboardFor(user.gender) });
    return;
  }

  switch (callback.data) {
    case "ai:decline":
      await sendMessage(env, chatId, "AI ကို မဖွင့်ထားပါ။ ရာသီမှတ်တမ်းကို AI ဆီ မပို့ပါ။", { reply_markup: mainKeyboardFor(user.gender) });
      break;
    case "ai:consent_chat":
    case "ai:consent_history": {
      const shareHistory = callback.data === "ai:consent_history" ? 1 : 0;
      await env.DB.prepare("INSERT INTO ai_consents (user_id, ai_enabled, share_period_history, consented_at, revoked_at) VALUES (?, 1, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'), NULL) ON CONFLICT(user_id) DO UPDATE SET ai_enabled = 1, share_period_history = excluded.share_period_history, consented_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), revoked_at = NULL").bind(user.id, shareHistory).run();
      await sendMessage(env, chatId, shareHistory ? "AI Chat ဖွင့်ပြီးပါပြီ။ သင်မေးတဲ့အခါ နောက်ဆုံးရာသီစတင်ရက် ၃ ခုအထိကို Groq ဆီပို့မယ်။ ပိတ်ရန် /ai_off ကို ပို့ပါ။" : "AI Chat ဖွင့်ပြီးပါပြီ။ သင်ပို့တဲ့မေးခွန်းသာ Groq ဆီပို့မယ်၊ ရာသီမှတ်တမ်းကို မပို့ပါ။ ပိတ်ရန် /ai_off ကို ပို့ပါ။", { reply_markup: mainKeyboardFor(user.gender) });
      break;
    }
    case "profile:cycle":
      await setState(env, user.id, "profile_cycle");
      await sendMessage(env, chatId, "ပုံမှန် cycle length ဘယ်နှရက်လဲ? 15 မှ 60 ကြား ကိန်းပြည့်ထည့်ပါ။ ဥပမာ 28", { reply_markup: mainKeyboardFor(user.gender) });
      break;
    case "profile:periodLength":
      await setState(env, user.id, "profile_period_length");
      await sendMessage(env, chatId, "ရာသီလာတတ်တဲ့ရက်အရေအတွက် ဘယ်နှရက်လဲ? 1 မှ 15 ကြား ထည့်ပါ။ ဥပမာ 5", { reply_markup: mainKeyboardFor(user.gender) });
      break;
    case "profile:lastPeriod":
      await setState(env, user.id, "profile_lastPeriod");
      await sendMessage(env, chatId, "နောက်ဆုံးရာသီစတင်ရက်ကို YYYY-MM-DD ပုံစံနဲ့ ထည့်ပါ။ ဥပမာ 2026-10-01", { reply_markup: mainKeyboardFor(user.gender) });
      break;
    case "period:today": {
      const today = yangonToday();
      const inserted = await env.DB.prepare("INSERT INTO period_logs (id, user_id, start_date) VALUES (?, ?, ?) ON CONFLICT(user_id,start_date) DO NOTHING")
        .bind(crypto.randomUUID(), user.id, today).run();
      if (inserted.meta.changes) await notifyPartnerPeriodStarted(env, user.id, today);
      await env.DB.prepare("UPDATE users SET last_period_start = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
        .bind(today, user.id).run();
      await sendMessage(env, chatId, `ယနေ့ (${today}) ကို ရာသီစတင်ရက်အဖြစ် မှတ်တမ်းတင်ပြီးပါပြီ။`, { reply_markup: mainKeyboardFor(user.gender) });
      break;
    }
    case "period:add":
      await setState(env, user.id, "period_start");
      await sendMessage(env, chatId, "ရာသီစတင်ရက်ကို YYYY-MM-DD ပုံစံနဲ့ ထည့်ပါ။ ဥပမာ 2026-10-01", { reply_markup: mainKeyboardFor(user.gender) });
      break;
    case "period:end": {
      const open = await env.DB.prepare("SELECT id, start_date FROM period_logs WHERE user_id = ? AND end_date IS NULL ORDER BY start_date DESC LIMIT 1")
        .bind(user.id).first<{id:string;start_date:string}>();
      if (!open) {
        await sendMessage(env, chatId, "ပြီးဆုံးရက်ထည့်ရန် မပြီးသေးတဲ့ ရာသီမှတ်တမ်း မရှိပါ။", { reply_markup: mainKeyboardFor(user.gender) });
        break;
      }
      const today = yangonToday();
      if (!isValidPeriodEndDate(open.start_date, today, today)) {
        await sendMessage(env, chatId, "စတင်ရက်နဲ့ ပြီးဆုံးရက်ကို စစ်ဆေးမရပါ။ ရက်စွဲအချက်အလက်ကို ပြန်စစ်ပါ။", { reply_markup: mainKeyboardFor(user.gender) });
        break;
      }
      await env.DB.prepare("UPDATE period_logs SET end_date = ? WHERE id = ? AND user_id = ?")
        .bind(today, open.id, user.id).run();
      await sendMessage(env, chatId, `ရာသီပြီးဆုံးရက် ${today} ကို မှတ်တမ်းတင်ပြီးပါပြီ။`, { reply_markup: mainKeyboardFor(user.gender) });
      break;
    }
    case "period:list":
      await sendMessage(env, chatId, await periodHistory(env, user.id), { reply_markup: mainKeyboardFor(user.gender) });
      break;
    default:
      await sendMessage(env, chatId, "ဒီရွေးချယ်မှုကို မသိပါ။ Menu မှ ပြန်ရွေးပါ။", { reply_markup: mainKeyboardFor(user.gender) });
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


/**
 * Server-side bootstrap only. Never expose AUTH_BOOTSTRAP_SECRET to browser code.
 * A Telegram WebApp initData verifier should replace this bootstrap flow before public Mini App launch.
 */
function constantTimeEqual(left: string, right: string): boolean {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i++) diff |= (a[i] || 0) ^ (b[i] || 0);
  return diff === 0;
}
async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}
type JsonErrorStatus = 400 | 401 | 403 | 404 | 409 | 500 | 503;
function jsonError(c: AppContext, status: JsonErrorStatus, error: string) {
  return c.json({ error }, status);
}
async function hmacSha256(key: ArrayBuffer, value: string): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const data = new TextEncoder().encode(value);
  return crypto.subtle.sign("HMAC", cryptoKey, data.buffer as ArrayBuffer);
}
function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}
async function verifyTelegramInitData(initData: string, botToken: string): Promise<Record<string, string> | null> {
  if (initData.length > 8192) return null;
  const params = new URLSearchParams(initData);
  const entries: [string, string][] = [];
  params.forEach((value, key) => entries.push([key, value]));
  if (params.getAll("hash").length !== 1) return null;
  const suppliedHash = params.get("hash") || "";
  if (!/^[a-f0-9]{64}$/i.test(suppliedHash)) return null;
  const authDates = params.getAll("auth_date");
  if (authDates.length !== 1 || !/^\d{10}$/.test(authDates[0])) return null;
  const authTime = Number(authDates[0]);
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(authTime) || authTime > now + 30 || now - authTime > 86400) return null;
  const userValues = params.getAll("user");
  if (userValues.length !== 1) return null;
  let user: unknown;
  try { user = JSON.parse(userValues[0]); } catch { return null; }
  if (!isPlainObject(user) || !Number.isSafeInteger(user.id) || Number(user.id) <= 0) return null;
  const checkString = entries
    .filter(([key]) => key !== "hash")
    .map(([key, value]) => [key, value] as [string, string])
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const secretKey = await hmacSha256(new TextEncoder().encode("WebAppData").buffer as ArrayBuffer, botToken);
  const calculatedHash = bytesToHex(new Uint8Array(await hmacSha256(secretKey, checkString)));
  if (!constantTimeEqual(calculatedHash, suppliedHash.toLowerCase())) return null;
  return Object.fromEntries(entries);
}
async function createBearerToken(env: Env, userId: string): Promise<{ token: string; expiresAt: string }> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const token = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  await env.DB.prepare(
    "INSERT INTO auth_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)"
  ).bind(tokenHash, userId, expiresAt).run();
  return { token, expiresAt };
}
async function apiUserId(c: AppContext): Promise<string | null> {
  const header = c.req.header("Authorization") || "";
  const match = /^Bearer ([A-Za-z0-9_-]{40,100})$/.exec(header);
  if (!match) return null;
  const tokenHash = await sha256Hex(match[1]);
  const row = await c.env.DB.prepare(
    "SELECT user_id FROM auth_tokens WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')"
  ).bind(tokenHash).first<{ user_id: string }>();
  return row?.user_id || null;
}
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function validDisplayName(value: unknown): value is string {
  return typeof value === "string" && value.trim().length >= 1 && value.trim().length <= 80;
}
async function syncLatestPeriodStart(env: Env, userId: string) {
  const latest = await env.DB.prepare(
    "SELECT start_date FROM period_logs WHERE user_id = ? ORDER BY start_date DESC LIMIT 1"
  ).bind(userId).first<{ start_date: string }>();
  await env.DB.prepare(
    "UPDATE users SET last_period_start = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?"
  ).bind(latest?.start_date || null, userId).run();
}

app.post("/api/auth/bootstrap", async (c) => {
  const expected = c.env.AUTH_BOOTSTRAP_SECRET;
  const supplied = c.req.header("X-Auth-Bootstrap-Secret") || "";
  if (!expected) return jsonError(c, 503, "Authentication bootstrap is not configured");
  if (!constantTimeEqual(supplied, expected)) return jsonError(c, 401, "Unauthorized");
  let body: unknown;
  try { body = await c.req.json(); } catch { return jsonError(c, 400, "Invalid JSON body"); }
  if (!isPlainObject(body) || typeof body.telegramUserId !== "string" || !/^\d{5,20}$/.test(body.telegramUserId)) {
    return jsonError(c, 400, "telegramUserId must be a Telegram numeric ID string");
  }
  const telegramUserId = body.telegramUserId;
  const id = `tg:${telegramUserId}`;
  const displayName = body.displayName === undefined ? null : body.displayName;
  if (displayName !== null && !validDisplayName(displayName)) return jsonError(c, 400, "displayName must be 1–80 characters");
  try {
    await c.env.DB.prepare(
      "INSERT OR IGNORE INTO users (id, telegram_user_id, display_name) VALUES (?, ?, ?)"
    ).bind(id, telegramUserId, displayName ? displayName.trim() : null).run();
    if (displayName) {
      await c.env.DB.prepare(
        "UPDATE users SET display_name = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?"
      ).bind(displayName.trim(), id).run();
    }
    const issued = await createBearerToken(c.env, id);
    return c.json({ ...issued, tokenType: "Bearer" }, 201);
  } catch (error) {
    console.error("Auth bootstrap failed", error instanceof Error ? error.name : "UnknownError");
    return jsonError(c, 500, "Could not create authentication token");
  }
});


/**
 * Telegram Mini App sign-in. The client sends raw Telegram.WebApp.initData;
 * identity fields from the client must never be trusted without this HMAC check.
 */
app.post("/api/auth/telegram-webapp", async (c) => {
  if (!c.env.TELEGRAM_BOT_TOKEN) return jsonError(c, 503, "Telegram authentication is not configured");
  let body: unknown;
  try { body = await c.req.json(); } catch { return jsonError(c, 400, "Invalid JSON body"); }
  if (!isPlainObject(body) || typeof body.initData !== "string") {
    return jsonError(c, 400, "initData string is required");
  }
  try {
    const verified = await verifyTelegramInitData(body.initData, c.env.TELEGRAM_BOT_TOKEN);
    if (!verified) return jsonError(c, 401, "Invalid or expired Telegram initData");
    const user = JSON.parse(verified.user) as { id: number; first_name?: string };
    const telegramUserId = String(user.id);
    const id = `tg:${telegramUserId}`;
    const displayName = typeof user.first_name === "string" ? user.first_name.slice(0, 80) : null;
    await c.env.DB.prepare(
      "INSERT OR IGNORE INTO users (id, telegram_user_id, display_name) VALUES (?, ?, ?)"
    ).bind(id, telegramUserId, displayName).run();
    if (displayName) {
      await c.env.DB.prepare(
        "UPDATE users SET display_name = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?"
      ).bind(displayName, id).run();
    }
    const issued = await createBearerToken(c.env, id);
    return c.json({ ...issued, tokenType: "Bearer" }, 201);
  } catch (error) {
    console.error("Telegram WebApp authentication failed", error instanceof Error ? error.name : "UnknownError");
    return jsonError(c, 500, "Could not authenticate Telegram user");
  }
});

app.get("/api/profile", async (c) => {
  const userId = await apiUserId(c);
  if (!userId) return jsonError(c, 401, "Unauthorized");
  const user = await c.env.DB.prepare(
    "SELECT id, display_name, gender, timezone, mode, date_of_birth, cycle_length_days, period_length_days, last_period_start, created_at, updated_at FROM users WHERE id = ?"
  ).bind(userId).first();
  if (!user) return jsonError(c, 404, "Profile not found");
  return c.json({ profile: user });
});

app.patch("/api/profile", async (c) => {
  const userId = await apiUserId(c);
  if (!userId) return jsonError(c, 401, "Unauthorized");
  let body: unknown;
  try { body = await c.req.json(); } catch { return jsonError(c, 400, "Invalid JSON body"); }
  if (!isPlainObject(body)) return jsonError(c, 400, "JSON object required");
  const allowed = new Set(["displayName", "gender", "cycleLengthDays", "periodLengthDays", "lastPeriodStart"]);
  if (Object.keys(body).some(key => !allowed.has(key))) return jsonError(c, 400, "Unsupported profile field");
  const updates: string[] = [];
  const values: (string | number | null)[] = [];
  if ("displayName" in body) {
    if (body.displayName !== null && !validDisplayName(body.displayName)) return jsonError(c, 400, "displayName must be null or 1–80 characters");
    updates.push("display_name = ?");
    values.push(body.displayName === null ? null : (body.displayName as string).trim());
  }
  if ("gender" in body) {
    if (body.gender !== "female" && body.gender !== "male") return jsonError(c, 400, "gender must be female or male");
    updates.push("gender = ?");
    values.push(body.gender);
  }
  if ("cycleLengthDays" in body) {
    if (!Number.isInteger(body.cycleLengthDays) || Number(body.cycleLengthDays) < 15 || Number(body.cycleLengthDays) > 60) {
      return jsonError(c, 400, "cycleLengthDays must be an integer from 15 to 60");
    }
    updates.push("cycle_length_days = ?");
    values.push(Number(body.cycleLengthDays));
  }
  if ("periodLengthDays" in body) {
    if (!Number.isInteger(body.periodLengthDays) || Number(body.periodLengthDays) < 1 || Number(body.periodLengthDays) > 15) {
      return jsonError(c, 400, "periodLengthDays must be an integer from 1 to 15");
    }
    updates.push("period_length_days = ?");
    values.push(Number(body.periodLengthDays));
  }
  if ("lastPeriodStart" in body) {
    const date = body.lastPeriodStart;
    if (date !== null && (typeof date !== "string" || !isValidPeriodDate(date, yangonToday()))) {
      return jsonError(c, 400, "lastPeriodStart must be null or a valid past/today ISO date");
    }
    updates.push("last_period_start = ?");
    values.push(date as string | null);
  }
  if (!updates.length) return jsonError(c, 400, "No profile fields provided");
  updates.push("updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')");
  try {
    await c.env.DB.prepare(`UPDATE users SET ${updates.join(", ")} WHERE id = ?`).bind(...values, userId).run();
    if ("lastPeriodStart" in body && typeof body.lastPeriodStart === "string") {
      const inserted = await c.env.DB.prepare(
        "INSERT OR IGNORE INTO period_logs (id, user_id, start_date) VALUES (?, ?, ?)"
      ).bind(crypto.randomUUID(), userId, body.lastPeriodStart).run();
      if (inserted.meta.changes) await notifyPartnerPeriodStarted(c.env, userId, body.lastPeriodStart);
    }
    const user = await c.env.DB.prepare(
      "SELECT id, display_name, timezone, mode, date_of_birth, cycle_length_days, period_length_days, last_period_start, created_at, updated_at FROM users WHERE id = ?"
    ).bind(userId).first();
    return c.json({ profile: user });
  } catch (error) {
    console.error("Profile update failed", error instanceof Error ? error.name : "UnknownError");
    return jsonError(c, 500, "Could not update profile");
  }
});


app.get("/api/predictions", async (c) => {
  const userId = await apiUserId(c);
  if (!userId) return jsonError(c, 401, "Unauthorized");
  const user = await c.env.DB.prepare(
    "SELECT cycle_length_days, last_period_start FROM users WHERE id = ?"
  ).bind(userId).first<{ cycle_length_days: number; last_period_start: string | null }>();
  if (!user) return jsonError(c, 404, "Profile not found");
  if (!user.last_period_start) {
    return c.json({ available: false, message: "ခန့်မှန်းချက်တွက်ရန် နောက်ဆုံးရာသီစတင်ရက်ကို အရင်ထည့်ပါ။" });
  }
  const history = await c.env.DB.prepare(
    "SELECT start_date FROM period_logs WHERE user_id = ? ORDER BY start_date DESC LIMIT 7"
  ).bind(userId).all<{ start_date: string }>();
  const starts = [user.last_period_start, ...(history.results || []).map(row => row.start_date)];
  const cycleLength = estimateCycleLength(starts, user.cycle_length_days || 28);
  const estimate = calculateCyclePredictions(user.last_period_start, cycleLength);
  return c.json({
    available: true,
    cycleLengthDays: cycleLength,
    ...estimate,
    disclaimer: "ခန့်မှန်းချက်သာဖြစ်ပြီး မမှန်နိုင်ပါ။ ကိုယ်ဝန်တားနည်းအဖြစ် မယုံကြည်ပါနှင့်။"
  });
});

app.get("/api/periods", async (c) => {
  const userId = await apiUserId(c);
  if (!userId) return jsonError(c, 401, "Unauthorized");
  const rawLimit = Number(c.req.query("limit") || 20);
  if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 100) return jsonError(c, 400, "limit must be between 1 and 100");
  const rows = await c.env.DB.prepare(
    "SELECT id, start_date, end_date, flow, symptoms_json, notes, created_at FROM period_logs WHERE user_id = ? ORDER BY start_date DESC LIMIT ?"
  ).bind(userId, rawLimit).all();
  return c.json({ periods: rows.results });
});

app.post("/api/periods", async (c) => {
  const userId = await apiUserId(c);
  if (!userId) return jsonError(c, 401, "Unauthorized");
  let body: unknown;
  try { body = await c.req.json(); } catch { return jsonError(c, 400, "Invalid JSON body"); }
  if (!isPlainObject(body) || typeof body.startDate !== "string" || !isValidPeriodDate(body.startDate, yangonToday())) {
    return jsonError(c, 400, "startDate must be a valid past/today ISO date");
  }
  const allowed = new Set(["startDate", "endDate", "flow", "symptoms", "notes"]);
  if (Object.keys(body).some(key => !allowed.has(key))) return jsonError(c, 400, "Unsupported period field");
  const endDate = body.endDate === undefined || body.endDate === null ? null : body.endDate;
  if (endDate !== null && (typeof endDate !== "string" || !isValidPeriodEndDate(body.startDate, endDate, yangonToday()))) {
    return jsonError(c, 400, "endDate must be on/after startDate and not in the future");
  }
  const flows = new Set(["light", "medium", "heavy"]);
  if (body.flow !== undefined && body.flow !== null && (typeof body.flow !== "string" || !flows.has(body.flow))) {
    return jsonError(c, 400, "flow must be light, medium, heavy, or null");
  }
  if (body.symptoms !== undefined && (!Array.isArray(body.symptoms) || body.symptoms.length > 20 ||
      body.symptoms.some(item => typeof item !== "string" || item.length > 40))) {
    return jsonError(c, 400, "symptoms must be an array of up to 20 short strings");
  }
  if (body.notes !== undefined && body.notes !== null && (typeof body.notes !== "string" || body.notes.length > 1000)) {
    return jsonError(c, 400, "notes must be null or at most 1000 characters");
  }
  try {
    const id = crypto.randomUUID();
    const result = await c.env.DB.prepare(
      "INSERT OR IGNORE INTO period_logs (id, user_id, start_date, end_date, flow, symptoms_json, notes) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).bind(id, userId, body.startDate, endDate, body.flow ?? null, JSON.stringify(body.symptoms ?? []), body.notes ?? null).run();
    if (!result.meta.changes) return jsonError(c, 409, "A period record already exists for this startDate");
    await c.env.DB.prepare(
      "UPDATE users SET last_period_start = CASE WHEN last_period_start IS NULL OR last_period_start < ? THEN ? ELSE last_period_start END, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?"
    ).bind(body.startDate, body.startDate, userId).run();
    const period = await c.env.DB.prepare(
      "SELECT id, start_date, end_date, flow, symptoms_json, notes, created_at FROM period_logs WHERE id = ? AND user_id = ?"
    ).bind(id, userId).first();
    await notifyPartnerPeriodStarted(c.env, userId, body.startDate);
    return c.json({ period }, 201);
  } catch (error) {
    console.error("Period creation failed", error instanceof Error ? error.name : "UnknownError");
    return jsonError(c, 500, "Could not create period record");
  }
});

app.patch("/api/periods/:id", async (c) => {
  const userId = await apiUserId(c);
  if (!userId) return jsonError(c, 401, "Unauthorized");
  const id = c.req.param("id");
  const current = await c.env.DB.prepare(
    "SELECT id, start_date, end_date, flow, symptoms_json, notes FROM period_logs WHERE id = ? AND user_id = ?"
  ).bind(id, userId).first<{id:string;start_date:string;end_date:string|null;flow:string|null;symptoms_json:string;notes:string|null}>();
  if (!current) return jsonError(c, 404, "Period record not found");
  let body: unknown;
  try { body = await c.req.json(); } catch { return jsonError(c, 400, "Invalid JSON body"); }
  if (!isPlainObject(body)) return jsonError(c, 400, "JSON object required");
  const allowed = new Set(["startDate", "endDate", "flow", "symptoms", "notes"]);
  if (!Object.keys(body).length || Object.keys(body).some(key => !allowed.has(key))) return jsonError(c, 400, "Unsupported or empty period update");
  const startDate = body.startDate === undefined ? current.start_date : body.startDate;
  if (typeof startDate !== "string" || !isValidPeriodDate(startDate, yangonToday())) return jsonError(c, 400, "startDate must be a valid past/today ISO date");
  const endDate = body.endDate === undefined ? current.end_date : body.endDate;
  if (endDate !== null && (typeof endDate !== "string" || !isValidPeriodEndDate(startDate, endDate, yangonToday()))) return jsonError(c, 400, "endDate must be null or on/after startDate and not in the future");
  const flow = body.flow === undefined ? current.flow : body.flow;
  if (flow !== null && flow !== "light" && flow !== "medium" && flow !== "heavy") return jsonError(c, 400, "Invalid flow");
  const symptoms = body.symptoms === undefined ? (() => { try { return JSON.parse(current.symptoms_json); } catch { return []; } })() : body.symptoms;
  if (!Array.isArray(symptoms) || symptoms.length > 20 || symptoms.some(item => typeof item !== "string" || item.length > 40)) return jsonError(c, 400, "symptoms must be an array of up to 20 short strings");
  const notes = body.notes === undefined ? current.notes : body.notes;
  if (notes !== null && (typeof notes !== "string" || notes.length > 1000)) return jsonError(c, 400, "notes must be null or at most 1000 characters");
  try {
    await c.env.DB.prepare(
      "UPDATE period_logs SET start_date = ?, end_date = ?, flow = ?, symptoms_json = ?, notes = ? WHERE id = ? AND user_id = ?"
    ).bind(startDate, endDate, flow, JSON.stringify(symptoms), notes, id, userId).run();
    await syncLatestPeriodStart(c.env, userId);
    const period = await c.env.DB.prepare(
      "SELECT id, start_date, end_date, flow, symptoms_json, notes, created_at FROM period_logs WHERE id = ? AND user_id = ?"
    ).bind(id, userId).first();
    if (current.start_date !== startDate) await notifyPartnerPeriodStarted(c.env, userId, startDate);
    return c.json({ period });
  } catch (error) {
    console.error("Period update failed", error instanceof Error ? error.name : "UnknownError");
    return jsonError(c, 409, "Could not update period record; check for duplicate startDate");
  }
});

app.delete("/api/periods/:id", async (c) => {
  const userId = await apiUserId(c);
  if (!userId) return jsonError(c, 401, "Unauthorized");
  const id = c.req.param("id");
  const result = await c.env.DB.prepare(
    "DELETE FROM period_logs WHERE id = ? AND user_id = ?"
  ).bind(id, userId).run();
  if (!result.meta.changes) return jsonError(c, 404, "Period record not found");
  await syncLatestPeriodStart(c.env, userId);
  return c.json({ ok: true });
});


/** Export the authenticated user's own records only. */



async function notifyPregnancyPartners(env: Env, ownerUserId: string, kind: "profile" | "appointment") {
  try {
    const rows = await env.DB.prepare("SELECT partner.telegram_user_id AS telegram_user_id FROM partner_links p JOIN users partner ON partner.id = p.partner_user_id WHERE p.owner_user_id = ? AND p.status = 'accepted' AND p.share_pregnancy_data = 1 AND p.pregnancy_notifications_allowed = 1 AND partner.telegram_user_id IS NOT NULL").bind(ownerUserId).all<{telegram_user_id:string}>();
    const message = kind === "profile" ? "🤍 သင့်ပါတနာက Her days မှာ Pregnancy အချက်အလက်ကို update လုပ်ထားပါတယ်။ ခွင့်ပြုထားတဲ့ မျှဝေထားသောအချက်အလက်များကို Mini App ရဲ့ Partner နေရာမှာ ကြည့်နိုင်ပါတယ်။" : "📅 သင့်ပါတနာက Her days မှာ prenatal appointment အသစ်တစ်ခု မှတ်တမ်းတင်ထားပါတယ်။ ခွင့်ပြုထားတဲ့ အချက်အလက်များကို Mini App ရဲ့ Partner နေရာမှာ ကြည့်နိုင်ပါတယ်။";
    for (const row of rows.results) {
      try { const chatId=Number(row.telegram_user_id); if (Number.isSafeInteger(chatId) && chatId > 0) await sendMessage(env,chatId,message); }
      catch (error) { console.error("Pregnancy partner notification failed", error instanceof Error ? error.name : "UnknownError"); }
    }
  } catch (error) { console.error("Pregnancy partner lookup failed", error instanceof Error ? error.name : "UnknownError"); }
}

/** Pregnancy profile is stored in D1; partner access requires explicit owner sharing. */
app.get("/api/pregnancy/profile", async (c) => {
  const userId = await apiUserId(c);
  if (!userId) return jsonError(c, 401, "Unauthorized");
  const profile = await c.env.DB.prepare("SELECT lmp_date, due_date, conception_date, ivf_transfer_date, ivf_embryo_age, updated_at FROM pregnancy_profiles WHERE user_id = ?").bind(userId).first();
  return c.json({ profile: profile || null });
});
app.put("/api/pregnancy/profile", async (c) => {
  const userId = await apiUserId(c);
  if (!userId) return jsonError(c, 401, "Unauthorized");
  let body: unknown; try { body = await c.req.json(); } catch { return jsonError(c, 400, "Invalid JSON body"); }
  if (!isPlainObject(body)) return jsonError(c, 400, "Invalid profile");
  const fields = ["lmpDate","dueDate","conceptionDate","ivfTransferDate"] as const;
  const values: Record<string,string|null> = {};
  for (const field of fields) {
    const value = body[field];
    if (value !== undefined && value !== null && value !== "" && (typeof value !== "string" || !isIsoDate(value))) return jsonError(c, 400, field + " must be a valid YYYY-MM-DD date");
    values[field] = typeof value === "string" && value ? value : null;
  }
  const age = body.ivfEmbryoAge;
  if (age !== undefined && age !== null && age !== "" && age !== 3 && age !== 5) return jsonError(c, 400, "ivfEmbryoAge must be 3 or 5");
  if (values.lmpDate && values.dueDate) return jsonError(c, 400, "Provide LMP or due date, not both");
  if (values.ivfTransferDate && (values.lmpDate || values.dueDate)) return jsonError(c, 400, "Provide either LMP/due date or IVF transfer date");
  try {
    await c.env.DB.prepare("INSERT INTO pregnancy_profiles (user_id,lmp_date,due_date,conception_date,ivf_transfer_date,ivf_embryo_age,updated_at) VALUES (?,?,?,?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(user_id) DO UPDATE SET lmp_date=excluded.lmp_date,due_date=excluded.due_date,conception_date=excluded.conception_date,ivf_transfer_date=excluded.ivf_transfer_date,ivf_embryo_age=excluded.ivf_embryo_age,updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')")
      .bind(userId,values.lmpDate,values.dueDate,values.conceptionDate,values.ivfTransferDate,age === 3 || age === 5 ? age : null).run();
    await notifyPregnancyPartners(c.env, userId, "profile");
    const profile = await c.env.DB.prepare("SELECT lmp_date, due_date, conception_date, ivf_transfer_date, ivf_embryo_age, updated_at FROM pregnancy_profiles WHERE user_id = ?").bind(userId).first();
    return c.json({ ok:true, profile });
  } catch (error) { console.error("Pregnancy profile save failed", error instanceof Error ? error.name : "UnknownError"); return jsonError(c,500,"Could not save pregnancy profile"); }
});
app.get("/api/prenatal/appointments", async (c) => {
  const userId = await apiUserId(c); if (!userId) return jsonError(c,401,"Unauthorized");
  const rows = await c.env.DB.prepare("SELECT id,title,appointment_date,notes,created_at,updated_at FROM prenatal_appointments WHERE user_id = ? ORDER BY appointment_date ASC LIMIT 100").bind(userId).all();
  return c.json({ appointments: rows.results || [] });
});
app.post("/api/prenatal/appointments", async (c) => {
  const userId = await apiUserId(c); if (!userId) return jsonError(c,401,"Unauthorized");
  let body: unknown; try { body = await c.req.json(); } catch { return jsonError(c,400,"Invalid JSON body"); }
  if (!isPlainObject(body) || typeof body.title !== "string" || !body.title.trim() || body.title.trim().length > 100 || typeof body.date !== "string" || !isIsoDate(body.date)) return jsonError(c,400,"Valid appointment title and date are required");
  if (body.notes !== undefined && body.notes !== null && (typeof body.notes !== "string" || body.notes.length > 500)) return jsonError(c,400,"Appointment notes must be 500 characters or fewer");
  const id = crypto.randomUUID();
  try {
    await c.env.DB.prepare("INSERT INTO prenatal_appointments (id,user_id,title,appointment_date,notes) VALUES (?,?,?,?,?)").bind(id,userId,body.title.trim(),body.date,typeof body.notes === "string" ? body.notes.trim() : null).run();
    await notifyPregnancyPartners(c.env,userId,"appointment");
    const appointment = await c.env.DB.prepare("SELECT id,title,appointment_date,notes,created_at,updated_at FROM prenatal_appointments WHERE id = ? AND user_id = ?").bind(id,userId).first();
    return c.json({ok:true,appointment},201);
  } catch (error) { console.error("Prenatal appointment save failed", error instanceof Error ? error.name : "UnknownError"); return jsonError(c,500,"Could not save appointment"); }
});
app.delete("/api/prenatal/appointments/:id", async (c) => {
  const userId = await apiUserId(c); if (!userId) return jsonError(c,401,"Unauthorized");
  const result = await c.env.DB.prepare("DELETE FROM prenatal_appointments WHERE id = ? AND user_id = ?").bind(c.req.param("id"),userId).run();
  if (!result.meta.changes) return jsonError(c,404,"Appointment not found");
  return c.json({ok:true});
});
app.get("/api/partners/:id/pregnancy", async (c) => {
  const userId = await apiUserId(c); if (!userId) return jsonError(c,401,"Unauthorized");
  const link = await c.env.DB.prepare("SELECT owner_user_id FROM partner_links WHERE id = ? AND partner_user_id = ? AND status = 'accepted' AND share_pregnancy_data = 1").bind(c.req.param("id"),userId).first<{owner_user_id:string}>();
  if (!link) return jsonError(c,403,"Partner has not shared pregnancy data");
  const [profile,appointments] = await Promise.all([
    c.env.DB.prepare("SELECT lmp_date,due_date,conception_date,ivf_transfer_date,ivf_embryo_age,updated_at FROM pregnancy_profiles WHERE user_id = ?").bind(link.owner_user_id).first(),
    c.env.DB.prepare("SELECT title,appointment_date,notes FROM prenatal_appointments WHERE user_id = ? ORDER BY appointment_date ASC LIMIT 100").bind(link.owner_user_id).all()
  ]);
  return c.json({profile:profile || null,appointments:appointments.results || []});
});

app.get("/api/partners", async (c) => {
  const userId = await apiUserId(c);
  if (!userId) return jsonError(c, 401, "Unauthorized");
  try {
    const rows = await c.env.DB.prepare("SELECT p.id, p.owner_user_id, p.partner_user_id, p.status, p.share_period_data, p.share_pregnancy_data, p.pregnancy_notifications_allowed, p.created_at, p.accepted_at, CASE WHEN p.owner_user_id = ? THEN partner.display_name ELSE owner.display_name END AS partner_name, CASE WHEN p.owner_user_id = ? THEN 'outgoing' ELSE 'incoming' END AS direction FROM partner_links p JOIN users owner ON owner.id = p.owner_user_id JOIN users partner ON partner.id = p.partner_user_id WHERE p.owner_user_id = ? OR p.partner_user_id = ? ORDER BY p.created_at DESC LIMIT 50").bind(userId, userId, userId, userId).all();
    return c.json({ partners: rows.results || [] });
  } catch (error) { console.error("Partner list failed", error instanceof Error ? error.name : "UnknownError"); return jsonError(c, 500, "Could not load partners"); }
});
app.post("/api/partners/invite", async (c) => {
  const userId = await apiUserId(c);
  if (!userId) return jsonError(c, 401, "Unauthorized");
  try {
    const random = new Uint32Array(2); crypto.getRandomValues(random);
    const code = String((random[0] * 0x100000000 + random[1]) % 100000000).padStart(8, "0");
    const codeHash = await sha256Hex(code);
    await c.env.DB.prepare("DELETE FROM partner_invites WHERE owner_user_id = ? AND used_at IS NULL").bind(userId).run();
    await c.env.DB.prepare("INSERT INTO partner_invites (id, owner_user_id, code_hash, expires_at) VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now','+24 hours'))").bind(crypto.randomUUID(), userId, codeHash).run();
    return c.json({ code, expiresInHours: 24 }, 201);
  } catch (error) { console.error("Partner invite creation failed", error instanceof Error ? error.name : "UnknownError"); return jsonError(c, 500, "Could not create partner invite"); }
});
app.post("/api/partners/accept", async (c) => {
  const userId = await apiUserId(c);
  if (!userId) return jsonError(c, 401, "Unauthorized");
  let body: unknown; try { body = await c.req.json(); } catch { return jsonError(c, 400, "Invalid JSON body"); }
  if (!isPlainObject(body) || typeof body.code !== "string" || !/^\d{8}$/.test(body.code)) return jsonError(c, 400, "Enter the 8-digit partner invite code");
  try {
    const invite = await c.env.DB.prepare("SELECT id, owner_user_id FROM partner_invites WHERE code_hash = ? AND used_at IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(await sha256Hex(body.code)).first<{id:string;owner_user_id:string}>();
    if (!invite) return jsonError(c, 404, "Invite code is invalid, expired, or already used");
    if (invite.owner_user_id === userId) return jsonError(c, 400, "You cannot use your own invite code");
    const existing = await c.env.DB.prepare("SELECT id FROM partner_links WHERE owner_user_id = ? AND partner_user_id = ? AND status = 'accepted'").bind(invite.owner_user_id, userId).first();
    if (existing) return jsonError(c, 409, "You are already connected to this partner");
    const consumed = await c.env.DB.prepare("UPDATE partner_invites SET used_by_user_id = ?, used_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND used_at IS NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(userId, invite.id).run();
    if (!consumed.meta.changes) return jsonError(c, 409, "Invite code has already been used");
    await c.env.DB.prepare("INSERT INTO partner_links (id, owner_user_id, partner_user_id, status, share_period_data, accepted_at) VALUES (?, ?, ?, 'accepted', 0, strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(owner_user_id,partner_user_id) DO UPDATE SET status = 'accepted', share_period_data = 0, accepted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(crypto.randomUUID(), invite.owner_user_id, userId).run();
    return c.json({ ok: true, message: "Partner connected. Period data remains private until the owner enables sharing." }, 201);
  } catch (error) { console.error("Partner invite acceptance failed", error instanceof Error ? error.name : "UnknownError"); return jsonError(c, 500, "Could not accept partner invite"); }
});
app.patch("/api/partners/:id", async (c) => {
  const userId = await apiUserId(c); if (!userId) return jsonError(c, 401, "Unauthorized");
  let body: unknown; try { body = await c.req.json(); } catch { return jsonError(c, 400, "Invalid JSON body"); }
  if (!isPlainObject(body)) return jsonError(c,400,"Invalid partner settings");
  const id = c.req.param("id");
  if (typeof body.sharePregnancyData === "boolean") {
    const result = body.sharePregnancyData
      ? await c.env.DB.prepare("UPDATE partner_links SET share_pregnancy_data = 1 WHERE id = ? AND owner_user_id = ? AND status = 'accepted'").bind(id,userId).run()
      : await c.env.DB.prepare("UPDATE partner_links SET share_pregnancy_data = 0, pregnancy_notifications_allowed = 0 WHERE id = ? AND owner_user_id = ? AND status = 'accepted'").bind(id,userId).run();
    if (!result.meta.changes) return jsonError(c,404,"Accepted partner link not found");
    return c.json({ok:true,sharePregnancyData:body.sharePregnancyData});
  }
  if (typeof body.pregnancyNotificationsAllowed === "boolean") {
    const result = body.pregnancyNotificationsAllowed
      ? await c.env.DB.prepare("UPDATE partner_links SET pregnancy_notifications_allowed = 1 WHERE id = ? AND partner_user_id = ? AND status = 'accepted' AND share_pregnancy_data = 1").bind(id,userId).run()
      : await c.env.DB.prepare("UPDATE partner_links SET pregnancy_notifications_allowed = 0 WHERE id = ? AND partner_user_id = ? AND status = 'accepted'").bind(id,userId).run();
    if (!result.meta.changes) return jsonError(c,403,"Partner must share pregnancy data before notifications can be enabled");
    return c.json({ok:true,pregnancyNotificationsAllowed:body.pregnancyNotificationsAllowed});
  }
  if (typeof body.sharePeriodData !== "boolean") return jsonError(c,400,"Unknown partner setting");
  const result = body.sharePeriodData
    ? await c.env.DB.prepare("UPDATE partner_links SET share_period_data = 1 WHERE id = ? AND owner_user_id = ? AND status = 'accepted'").bind(id,userId).run()
    : await c.env.DB.prepare("UPDATE partner_links SET share_period_data = 0, partner_reminders_allowed = 0, remind_upcoming = 0, remind_started = 0, reminder_consent_requested_at = NULL WHERE id = ? AND owner_user_id = ? AND status = 'accepted'").bind(id,userId).run();
  if (!result.meta.changes) return jsonError(c,404,"Accepted partner link not found");
  return c.json({ok:true,sharePeriodData:body.sharePeriodData,reminderConsentRequired:body.sharePeriodData});
});
app.get("/api/partners/:id/periods", async (c) => {
  const userId = await apiUserId(c); if (!userId) return jsonError(c, 401, "Unauthorized");
  const link = await c.env.DB.prepare("SELECT owner_user_id FROM partner_links WHERE id = ? AND partner_user_id = ? AND status = 'accepted' AND share_period_data = 1").bind(c.req.param("id"), userId).first<{owner_user_id:string}>();
  if (!link) return jsonError(c, 403, "Partner has not shared period data");
  const rows = await c.env.DB.prepare("SELECT start_date, end_date, flow, symptoms_json, notes FROM period_logs WHERE user_id = ? ORDER BY start_date DESC LIMIT 100").bind(link.owner_user_id).all();
  return c.json({ periods: rows.results || [] });
});
app.delete("/api/partners/:id", async (c) => {
  const userId = await apiUserId(c); if (!userId) return jsonError(c, 401, "Unauthorized");
  const result = await c.env.DB.prepare("DELETE FROM partner_links WHERE id = ? AND (owner_user_id = ? OR partner_user_id = ?)").bind(c.req.param("id"), userId, userId).run();
  if (!result.meta.changes) return jsonError(c, 404, "Partner link not found");
  return c.json({ ok: true });
});

app.get("/api/export", async (c) => {
  const userId = await apiUserId(c);
  if (!userId) return jsonError(c, 401, "Unauthorized");
  try {
    const profile = await c.env.DB.prepare(
      "SELECT id, display_name, timezone, mode, date_of_birth, cycle_length_days, period_length_days, last_period_start, estimated_due_date, created_at, updated_at FROM users WHERE id = ?"
    ).bind(userId).first();
    if (!profile) return jsonError(c, 404, "Profile not found");
    const periods = await c.env.DB.prepare(
      "SELECT id, start_date, end_date, flow, symptoms_json, notes, created_at FROM period_logs WHERE user_id = ? ORDER BY start_date DESC"
    ).bind(userId).all();
    const pregnancy = await c.env.DB.prepare(
      "SELECT due_date, last_period_start, notes, created_at, updated_at FROM pregnancy_logs WHERE user_id = ?"
    ).bind(userId).first();
    const partnerLinks = await c.env.DB.prepare(
      "SELECT status, share_period_data, created_at, accepted_at FROM partner_links WHERE owner_user_id = ? OR partner_user_id = ?"
    ).bind(userId, userId).all();
    return c.json({
      exportedAt: new Date().toISOString(),
      profile,
      periods: periods.results,
      pregnancy: pregnancy || null,
      partnerLinks: partnerLinks.results
    }, 200, { "Content-Disposition": 'attachment; filename="her-days-data-export.json"' });
  } catch (error) {
    console.error("Data export failed", error instanceof Error ? error.name : "UnknownError");
    return jsonError(c, 500, "Could not export user data");
  }
});

/**
 * Permanently deletes the authenticated account and FK-cascaded records.
 * Requires an explicit confirmation phrase to reduce accidental deletion.
 */
app.delete("/api/account", async (c) => {
  const userId = await apiUserId(c);
  if (!userId) return jsonError(c, 401, "Unauthorized");
  let body: unknown;
  try { body = await c.req.json(); } catch { return jsonError(c, 400, "Invalid JSON body"); }
  if (!isPlainObject(body) || body.confirm !== "DELETE MY DATA") {
    return jsonError(c, 400, 'To permanently delete your account, send {"confirm":"DELETE MY DATA"}');
  }
  try {
    const result = await c.env.DB.prepare("DELETE FROM users WHERE id = ?").bind(userId).run();
    if (!result.meta.changes) return jsonError(c, 404, "Profile not found");
    // auth_tokens and health records are removed by their foreign-key cascades.
    return c.json({ ok: true, message: "Account and associated records deleted" });
  } catch (error) {
    console.error("Account deletion failed", error instanceof Error ? error.name : "UnknownError");
    return jsonError(c, 500, "Could not delete account");
  }
});

app.post("/api/auth/revoke", async (c) => {
  const header = c.req.header("Authorization") || "";
  const match = /^Bearer ([A-Za-z0-9_-]{40,100})$/.exec(header);
  if (!match) return jsonError(c, 401, "Unauthorized");
  const tokenHash = await sha256Hex(match[1]);
  const result = await c.env.DB.prepare(
    "UPDATE auth_tokens SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE token_hash = ? AND revoked_at IS NULL"
  ).bind(tokenHash).run();
  if (!result.meta.changes) return jsonError(c, 401, "Unauthorized");
  return c.json({ ok: true });
});


app.notFound((c) => c.json({ error: "Not found" }, 404));
app.onError((error, c) => {
  console.error("Unhandled request error", error.name);
  return c.json({ error: "Internal server error" }, 500);
});

export default Object.assign(app, {
  scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(sendUpcomingPartnerReminders(env));
  }
});

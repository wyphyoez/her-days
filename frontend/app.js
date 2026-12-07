(() => {
  "use strict";
  const API_BASE = "https://her-days-api.wyphyoez.workers.dev";
  const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
  const $ = (id) => document.getElementById(id);
  const state = { token: "", profile: null, periods: [], predictions: null, partners: [], busy: false };
  const tokenKey = "her-days-session-token";
  let toastTimer;
  let modalTrigger = null;
  let calendarMonth = Number(dateToday().slice(5,7)) - 1;
  let calendarYear = Number(dateToday().slice(0,4));
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function haptic(kind) {
    try {
      if (!tg || !tg.isVersionAtLeast || !tg.isVersionAtLeast('6.1')) return;
      if (kind === 'selection') tg.HapticFeedback?.selectionChanged();
      else tg.HapticFeedback?.notificationOccurred(kind);
    } catch (_) { /* Unsupported clients must remain usable. */ }
  }
  function syncBackButton() {
    try {
      if (!tg?.isVersionAtLeast?.('6.1')) return;
      if (document.querySelector('.modal:not(.hidden)')) tg.BackButton?.show();
      else tg.BackButton?.hide();
    } catch (_) {}
  }
  function syncSafeArea() {
    ['top','bottom','left','right'].forEach(side => {
      const safe = Math.max(0, Number(tg?.safeAreaInset?.[side]) || 0);
      const content = Math.max(0, Number(tg?.contentSafeAreaInset?.[side]) || 0);
      document.documentElement.style.setProperty('--tg-safe-' + side, (safe + content) + 'px');
    });
  }

  function setStatus(text, kind) {
    const el = $("connection-status");
    el.innerHTML = '<span class="status-dot"></span> ' + escapeHtml(text);
    el.className = "status-pill" + (kind ? " " + kind : "");
  }
  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
  }
  function showToast(message) {
    const el = $("toast");
    el.textContent = message;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 3000);
  }
  function showError(id, message) {
    const el = $(id);
    el.textContent = message;
    el.classList.remove("hidden");
  }
  function clearError(id) {
    const el = $(id);
    el.textContent = "";
    el.classList.add("hidden");
  }
  function openModal(id) {
    modalTrigger = document.activeElement;
    clearError(id === "profile-modal" ? "profile-form-error" : "period-form-error");
    $(id).classList.remove("hidden");
    document.body.style.overflow = "hidden";
    syncBackButton();
    $(id).querySelector('button, input, select, textarea')?.focus({ preventScroll: true });
  }
  function closeModal(id) {
    $(id).classList.add("hidden");
    document.body.style.overflow = "";
    syncBackButton();
    modalTrigger?.focus({ preventScroll: true });
  }
  function setBusy(form, busy, label) {
    const button = form.querySelector('button[type="submit"]');
    if (!button.dataset.originalText) button.dataset.originalText = button.textContent;
    button.disabled = busy;
    button.textContent = busy ? label : button.dataset.originalText;
  }
  function dateToday() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Yangon", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  }
  function formatDate(value) {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "မထည့်ရသေး";
    const [year, month, day] = value.split("-").map(Number);
    return new Intl.DateTimeFormat("my-MM", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, day, 12)));
  }
  function showNotice() {
    $("loading-view").classList.add("hidden");
    $("app-view").classList.add("hidden");
    $("bottom-nav").classList.add("hidden");
    $("telegram-required").classList.remove("hidden");
    setStatus("Telegram လိုအပ်သည်", "error");
  }
  async function api(path, options = {}) {
    const headers = { "Accept": "application/json", ...(options.headers || {}) };
    if (state.token) headers.Authorization = "Bearer " + state.token;
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(API_BASE + path, { ...options, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body) });
    let payload = {};
    try { payload = await response.json(); } catch (_) { /* handled below */ }
    if (response.status === 401 && path !== "/api/auth/telegram-webapp") {
      state.token = "";
      sessionStorage.removeItem(tokenKey);
    }
    if (!response.ok) throw new Error(payload.error || payload.message || ("Request failed (" + response.status + ")"));
    return payload;
  }
  async function authenticate() {
    if (!tg || !tg.initData) {
      showNotice();
      return false;
    }
    tg.ready();
    if (typeof tg.expand === "function") tg.expand();
    if (tg.themeParams && tg.colorScheme === "dark") {
      // Keep the approved light palette for predictable health-data readability.
    }
    const saved = sessionStorage.getItem(tokenKey);
    if (saved) {
      state.token = saved;
      try {
        await api("/api/profile");
        return true;
      } catch (_) {
        state.token = "";
        sessionStorage.removeItem(tokenKey);
      }
    }
    const result = await api("/api/auth/telegram-webapp", { method: "POST", body: { initData: tg.initData } });
    if (!result.token) throw new Error("Authentication token မရရှိပါ။");
    state.token = result.token;
    sessionStorage.setItem(tokenKey, result.token);
    return true;
  }
  async function loadData() {
    const [profileResult, periodResult, predictionResult, partnerResult] = await Promise.allSettled([
      api("/api/profile"),
      api("/api/periods?limit=50"),
      api("/api/predictions"),
      api("/api/partners")
    ]);
    if (profileResult.status !== "fulfilled") throw profileResult.reason;
    state.profile = profileResult.value.profile;
    state.periods = periodResult.status === "fulfilled" ? (periodResult.value.periods || []) : [];
    state.predictions = predictionResult.status === "fulfilled" ? predictionResult.value : null;
    state.partners = partnerResult.status === "fulfilled" ? (partnerResult.value.partners || []) : [];
    renderPartners();
    renderProfile();
    renderPeriods();
    renderPredictions();
    $("loading-view").classList.add("hidden");
    $("telegram-required").classList.add("hidden");
    $("app-view").classList.remove("hidden");
    $("bottom-nav").classList.remove("hidden");
    setStatus("ချိတ်ဆက်ပြီး", "online");
    if (periodResult.status === "rejected") showToast("ရာသီမှတ်တမ်းကို ဖတ်မရပါ။ ပြန်စမ်းကြည့်ပါ။");
    if (predictionResult.status === "rejected") showToast("ခန့်မှန်းချက်ကို ယခု မရရှိနိုင်သေးပါ။");
    if (!state.profile.gender) openProfileModal();
  }
  async function loadPartners() {
    const result = await api("/api/partners");
    state.partners = result.partners || [];
    renderPartners();
  }
  function renderPartners() {
    const container = $("partner-list");
    if (!state.partners.length) {
      container.innerHTML = '<div class="empty-state"><span class="empty-icon">♡</span><p>ပါတနာ မချိတ်ဆက်ရသေးပါ။</p></div>';
      return;
    }
    container.innerHTML = state.partners.map(partner => {
      const name = escapeHtml(partner.partner_name || "Her days အသုံးပြုသူ");
      const accepted = partner.status === "accepted";
      const status = accepted ? "ချိတ်ဆက်ပြီး" : partner.status === "pending" ? "လက်ခံရန် စောင့်နေသည်" : "ပိတ်ထားသည်";
      const outgoing = partner.direction === "outgoing" && accepted;
      const incoming = partner.direction === "incoming" && accepted;
      const share = outgoing
        ? '<label class="partner-share"><input type="checkbox" data-share-partner="' + escapeHtml(partner.id) + '"' + (Number(partner.share_period_data) === 1 ? " checked" : "") + '> ကျွန်ုပ်၏ ရာသီမှတ်တမ်းကို မျှဝေမည်</label>' +
          '<label class="partner-share"><input type="checkbox" data-share-pregnancy="' + escapeHtml(partner.id) + '"' + (Number(partner.share_pregnancy_data) === 1 ? " checked" : "") + '> ကိုယ်ဝန်အချက်အလက်နှင့် Appointment မျှဝေမည်</label>'
        : (incoming && Number(partner.share_period_data) === 1
          ? '<button class="button button-outline button-full" type="button" data-view-shared="' + escapeHtml(partner.id) + '">မျှဝေထားသော ရာသီမှတ်တမ်းကြည့်ရန်</button>'
          : '');
      const pregnancy = incoming && Number(partner.share_pregnancy_data) === 1
        ? '<button class="button button-outline button-full" type="button" data-view-pregnancy="' + escapeHtml(partner.id) + '">မျှဝေထားသော Pregnancy Data ကြည့်ရန်</button>' +
          '<label class="partner-share"><input type="checkbox" data-pregnancy-notifications="' + escapeHtml(partner.id) + '"' + (Number(partner.pregnancy_notifications_allowed) === 1 ? " checked" : "") + '> Pregnancy Update / Appointment Notification လက်ခံမည်</label>'
        : '';
      return '<article class="partner-card"><div class="partner-card-top"><div><strong>' + name + '</strong><p class="muted">' + status + '</p></div><button class="mini-button" type="button" data-remove-partner="' + escapeHtml(partner.id) + '" aria-label="ပါတနာဖြုတ်ရန်">×</button></div>' + (share || '') + pregnancy + (accepted && !share && !pregnancy ? '<p class="field-hint">ပိုင်ရှင်က မျှဝေခွင့်ပြုထားသော အချက်အလက်များကိုသာ ကြည့်နိုင်ပါတယ်။</p>' : '') + '</article>';
    }).join("");
  }
  async function createPartnerInvite() {
    const button = $("create-partner-invite");
    button.disabled = true;
    try {
      const result = await api("/api/partners/invite", { method: "POST" });
      $("partner-invite-result").innerHTML = '<p>ဒီကုဒ်ကို ပါတနာထံ ပေးပို့ပါ။ ၂၄ နာရီအတွင်း တစ်ကြိမ်သာ အသုံးပြုနိုင်ပါတယ်။</p><div class="partner-code-display"><strong>' + escapeHtml(result.code) + '</strong><button class="button button-outline" id="copy-partner-code" type="button">Copy</button></div>';
      $("partner-invite-result").classList.remove("hidden");
      $("copy-partner-code").addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(result.code); showToast("ဖိတ်ခေါ်ကုဒ် ကူးပြီးပါပြီ။"); }
        catch (_) { showToast("ကုဒ်ကို ဖိပြီး ကိုယ်တိုင်ကူးယူပါ။"); }
      });
    } catch (error) { showToast(error.message || "ဖိတ်ခေါ်ကုဒ် ဖန်တီးမရပါ။"); }
    finally { button.disabled = false; }
  }
  async function acceptPartnerInvite(event) {
    event.preventDefault();
    $("partner-form-error").textContent = "";
    const form = $("partner-accept-form");
    const code = $("partner-code-input").value.trim();
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
      await api("/api/partners/accept", { method: "POST", body: { code } });
      $("partner-code-input").value = "";
      await loadPartners();
      showToast("ပါတနာ ချိတ်ဆက်ပြီးပါပြီ။");
    } catch (error) { $("partner-form-error").textContent = error.message || "ကုဒ်ကို လက်ခံမရပါ။"; }
    finally { submit.disabled = false; }
  }
  async function togglePartnerSharing(id, enabled) {
    try {
      await api("/api/partners/" + encodeURIComponent(id), { method: "PATCH", body: { sharePeriodData: enabled } });
      await loadPartners();
      showToast(enabled ? "ရာသီမှတ်တမ်း မျှဝေမှု ဖွင့်ပြီးပါပြီ။" : "ရာသီမှတ်တမ်း မျှဝေမှု ပိတ်ပြီးပါပြီ။");
    } catch (error) { showToast(error.message || "ပြောင်းလဲမရပါ။"); await loadPartners(); }
  }
  async function togglePregnancySharing(id, enabled) {
    try {
      await api("/api/partners/" + encodeURIComponent(id), { method: "PATCH", body: { sharePregnancyData: enabled } });
      await loadPartners();
      showToast(enabled ? "Pregnancy အချက်အလက်မျှဝေမှု ဖွင့်ပြီးပါပြီ။ Partner က notification ကို သီးခြားခွင့်ပြုရပါမယ်။" : "Pregnancy အချက်အလက်မျှဝေမှု ပိတ်ပြီးပါပြီ။");
    } catch (error) { showToast(error.message || "Pregnancy sharing ပြောင်းလဲမရပါ။"); await loadPartners(); }
  }
  async function togglePregnancyNotifications(id, enabled) {
    try {
      await api("/api/partners/" + encodeURIComponent(id), { method: "PATCH", body: { pregnancyNotificationsAllowed: enabled } });
      await loadPartners();
      showToast(enabled ? "Pregnancy notification ဖွင့်ပြီးပါပြီ။" : "Pregnancy notification ပိတ်ပြီးပါပြီ။");
    } catch (error) { showToast(error.message || "Notification setting ပြောင်းလဲမရပါ။"); await loadPartners(); }
  }
  async function viewSharedPregnancy(id) {
    const target = $("shared-pregnancy");
    target.classList.remove("hidden");
    target.innerHTML = '<p class="muted">Pregnancy data ဖတ်နေသည်…</p>';
    try {
      const result = await api("/api/partners/" + encodeURIComponent(id) + "/pregnancy");
      const p = result.profile || {};
      const date = value => value ? escapeHtml(formatDate(value)) : "မထည့်ရသေး";
      const items = [
        ["LMP",p.lmp_date],["Due Date",p.due_date],["Conception Date",p.conception_date],
        ["IVF Transfer Date",p.ivf_transfer_date],["IVF Embryo Age",p.ivf_embryo_age ? p.ivf_embryo_age + "-day embryo" : null]
      ];
      target.innerHTML = '<h3>မျှဝေထားသော Pregnancy Data</h3>' +
        items.map(([label,value]) => '<article class="partner-card"><strong>' + label + '</strong><p class="muted">' + (label === "IVF Embryo Age" ? escapeHtml(value || "မထည့်ရသေး") : date(value)) + '</p></article>').join("") +
        '<h3>Appointment များ</h3>' + ((result.appointments || []).length ? result.appointments.map(x => '<article class="partner-card"><strong>' + escapeHtml(x.title) + '</strong><p class="muted">' + date(x.appointment_date) + '</p>' + (x.notes ? '<p>' + escapeHtml(x.notes) + '</p>' : '') + '</article>').join("") : '<p class="muted">Appointment မရှိသေးပါ။</p>');
    } catch (error) { target.innerHTML = '<p class="form-error">' + escapeHtml(error.message || "Pregnancy data ဖတ်မရပါ။") + '</p>'; }
  }
  async function removePartner(id) {
    if (!window.confirm("ဒီပါတနာချိတ်ဆက်မှုကို ဖြုတ်မှာ သေချာပါသလား?")) return;
    try {
      await api("/api/partners/" + encodeURIComponent(id), { method: "DELETE" });
      $("shared-periods").classList.add("hidden");
      await loadPartners();
      showToast("ပါတနာချိတ်ဆက်မှု ဖြုတ်ပြီးပါပြီ။");
    } catch (error) { showToast(error.message || "ပါတနာကို ဖြုတ်မရပါ။"); }
  }
  async function viewSharedPeriods(id) {
    const target = $("shared-periods");
    target.classList.remove("hidden");
    target.innerHTML = '<p class="muted">မှတ်တမ်းကို ဖတ်နေသည်…</p>';
    try {
      const result = await api("/api/partners/" + encodeURIComponent(id) + "/periods");
      if (!result.periods.length) target.innerHTML = '<h3>မျှဝေထားသော ရာသီမှတ်တမ်း</h3><p class="muted">မျှဝေထားသော မှတ်တမ်း မရှိသေးပါ။</p>';
      else target.innerHTML = '<h3>မျှဝေထားသော ရာသီမှတ်တမ်း</h3>' + result.periods.map(p => '<article class="partner-card"><strong>' + escapeHtml(formatDate(p.start_date)) + '</strong><p class="muted">' + escapeHtml(p.end_date ? "ပြီးဆုံး " + formatDate(p.end_date) : "ပြီးဆုံးရက် မထည့်ရသေး") + (p.flow ? " · " + ({light:"နည်း",medium:"ပုံမှန်",heavy:"များ"}[p.flow] || "") : "") + '</p></article>').join("");
    } catch (error) { target.innerHTML = '<p class="form-error">' + escapeHtml(error.message || "မှတ်တမ်းဖတ်မရပါ။") + '</p>'; }
  }
  function renderProfile() {
    const p = state.profile || {};
    const name = p.display_name || (tg && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.first_name) || "မင်္ဂလာပါ";
    $("welcome-title").textContent = name + " ရေ ♡";
    $("welcome-subtitle").textContent = p.gender === "male"
      ? "ပါတနာကို နားလည်ပေးဖို့နဲ့ အတူတူဂရုစိုက်ဖို့။"
      : "ဒီနေ့ ကိုယ့်အတွက် အချိန်လေးပေးပါ။";
    $("hero-flower").textContent = p.gender === "male" ? "♡" : "✿";
    $("hero-flower").setAttribute("aria-label", p.gender === "male" ? "Partner care" : "Self care");
    $("profile-name").textContent = p.display_name || "မသတ်မှတ်ရသေး";
    $("profile-cycle").textContent = (p.cycle_length_days || 28) + " ရက်";
    $("cycle-length").textContent = (p.cycle_length_days || 28) + " ရက်";
    $("last-period").textContent = formatDate(p.last_period_start);
    $("cycle-hint").textContent = p.last_period_start ? "မှတ်တမ်းတွေကို ပုံမှန်ထည့်ပေးရင် ခန့်မှန်းချက် ပိုအထောက်အကူဖြစ်နိုင်ပါတယ်။" : "ခန့်မှန်းချက်ရဖို့ နောက်ဆုံးရာသီစတင်ရက်ကို ထည့်ပါ။";
    document.body.dataset.gender = p.gender || "unset";
    const male = p.gender === "male";
    const female = p.gender === "female";
    const hideFemaleFeatures = !female;
    ["cycle-dashboard","predictions-section","fertility-tools-section","pregnancy-tracker-section","periods-section"].forEach(id => $(id).classList.toggle("hidden", hideFemaleFeatures));
    document.querySelectorAll('#bottom-nav [data-target="predictions"], #bottom-nav [data-target="fertility"], #bottom-nav [data-target="pregnancy"], #bottom-nav [data-target="periods"]').forEach(el => el.classList.toggle("hidden", hideFemaleFeatures));
    $("partners-panel").querySelector(".field-hint").textContent = male
      ? "ပါတနာထံမှ ရရှိထားသော ဖိတ်ခေါ်ကုဒ်ကို ထည့်ပြီး ချိတ်ဆက်ပါ။ မျှဝေခွင့်ပြုထားသော အချက်အလက်များကိုသာ မြင်နိုင်ပါတယ်။"
      : "ပါတနာကို ဖိတ်ခေါ်ပြီး မျှဝေလိုသော အချက်အလက်ကို ကိုယ်တိုင်ရွေးချယ်ပါ။ ရာသီမှတ်တမ်းမျှဝေမှုကို ပုံမှန်အားဖြင့် ပိတ်ထားပါတယ်။";
    $("partner-accept-form").querySelector("label").textContent = male
      ? "ပါတနာထံမှ ရရှိထားသော ၈ လုံးဖိတ်ခေါ်ကုဒ်"
      : "ပါတနာထံမှ ရရှိထားသော ၈ လုံးကုဒ်";
    $("create-partner-invite").textContent = male ? "＋ ဖိတ်ခေါ်ကုဒ် အသစ်ဖန်တီးရန်" : "＋ ပါတနာဖိတ်ခေါ်ကုဒ် ဖန်တီးရန်";
    $("partners-panel").querySelector("h2").textContent = male ? "ပါတနာနှင့် ချိတ်ဆက်မှု" : "ပါတနာ";
    ["cycle-dashboard","predictions-section","fertility-tools-section","pregnancy-tracker-section","periods-section"].forEach(id => $(id).setAttribute("aria-hidden", String(hideFemaleFeatures)));
    renderCycleVisual();
    document.body.dataset.profileReady = "true";
  }
  function renderCycleVisual() {
    const p = state.profile || {};
    const day = HerDaysUX.cycleDay(p.last_period_start, dateToday());
    const length = p.cycle_length_days || 28;
    $('cycle-day').textContent = day === null ? '—' : String(day);
    $('cycle-day-caption').textContent = day === null ? 'ရက်စွဲထည့်ပါ' : 'ရက်မြောက်';
    $('cycle-ring').setAttribute('aria-label', day === null ? 'စက်ဝန်းစတင်ရက် မထည့်ရသေးပါ' : 'စက်ဝန်း ' + day + ' ရက်မြောက်');
    const progress = day === null ? 0 : Math.min(day / length, 1) * 478;
    $('ring-progress').setAttribute('stroke-dasharray', progress + ' 478');
    $('cycle-progress-note').textContent = day > length ? 'ပုံမှန်စက်ဝန်းရက်ထက် ကျော်နေပါတယ်။ ရက်စွဲမှတ်တမ်းကို စစ်ပါ။' : 'စတင်ရက်မှ ယနေ့အထိ ရက်အရေအတွက်ပါ။';
  }
  function renderCalendar() {
    $('calendar-title').textContent = new Intl.DateTimeFormat('my-MM', { month:'long', year:'numeric', timeZone:'UTC' }).format(new Date(Date.UTC(calendarYear, calendarMonth, 1)));
    const { offset, days } = HerDaysUX.calendarDays(calendarYear, calendarMonth);
    const labels = { recorded:'ရာသီမှတ်တမ်း', predicted:'ခန့်မှန်းရာသီစတင်ရက်', fertile:'Fertile window', ovulation:'ခန့်မှန်းမျိုးဥကြွေရက်' };
    $('calendar-days').innerHTML = '<span aria-hidden="true"></span>'.repeat(offset) + days.map(date => {
      const kind = HerDaysUX.dateKind(date, state.periods, state.predictions);
      return '<div role="listitem" class="calendar-day ' + kind + (date === dateToday() ? ' today' : '') + '" aria-label="' + escapeHtml(formatDate(date) + (kind ? ' · ' + labels[kind] : '') + (date === dateToday() ? ' · ယနေ့' : '')) + '"' + (date === dateToday() ? ' aria-current="date"' : '') + '>' + Number(date.slice(8)) + '</div>';
    }).join('');
  }
  function renderPredictions() {
    renderCalendar();
    const p = state.predictions;
    if (!p || !p.available) {
      $("prediction-card").innerHTML = '<div class="empty-state"><span class="empty-icon">✧</span><p>' + escapeHtml((p && p.message) || "ခန့်မှန်းချက်ကြည့်ဖို့ ရာသီစတင်ရက်ကို အရင်ထည့်ပါ။") + '</p><button id="prediction-profile-button" class="button button-primary" type="button">ရက်ထည့်ရန်</button></div>';
      $("prediction-profile-button").addEventListener("click", openProfileModal);
      return;
    }
    const items = [
      ["နောက်ရာသီ ခန့်မှန်းရက်", p.nextPeriod],
      ["မျိုးဥကြွေ ခန့်မှန်းရက်", p.ovulation],
      ["Fertile window စတင်", p.fertileStart],
      ["Fertile window ပြီးဆုံး", p.fertileEnd]
    ];
    $("prediction-card").innerHTML = '<div class="prediction-grid">' + items.map(([label, value]) => '<div class="prediction-item"><span class="prediction-label">' + escapeHtml(label) + '</span><strong class="prediction-date">' + escapeHtml(formatDate(value)) + '</strong></div>').join("") + '</div><p class="prediction-foot">တွက်ချက်ရာတွင် သုံးထားသော cycle length: ' + escapeHtml(p.cycleLengthDays) + ' ရက်</p>';
  }
  function renderPeriods() {
    const container = $("period-list");
    if (!state.periods.length) {
      container.innerHTML = '<div class="empty-state"><span class="empty-icon">♡</span><p>မှတ်တမ်း မရှိသေးပါ။ ပထမဆုံးရက်ကို မှတ်ထားလိုက်ပါ။</p></div>';
      return;
    }
    container.innerHTML = state.periods.map(period => {
      const day = /^\d{4}-\d{2}-\d{2}$/.test(period.start_date) ? period.start_date.slice(8, 10) : "—";
      const month = /^\d{4}-\d{2}-\d{2}$/.test(period.start_date) ? period.start_date.slice(5, 7) : "";
      const flow = ({ light: "နည်း", medium: "ပုံမှန်", heavy: "များ" })[period.flow] || "ပမာဏ မရွေးရသေး";
      let notes = period.notes || "";
      try {
        if (period.symptoms_json && period.symptoms_json !== "[]") {
          const symptoms = JSON.parse(period.symptoms_json);
          if (Array.isArray(symptoms) && symptoms.length) notes = [notes, symptoms.join("၊ ")].filter(Boolean).join(" · ");
        }
      } catch (_) {}
      return '<article class="period-item"><div class="period-date-icon"><strong>' + escapeHtml(day) + '</strong><span>' + escapeHtml(month) + '</span></div><div class="period-info"><strong>' + escapeHtml(formatDate(period.start_date)) + '</strong><p>' + escapeHtml(flow) + (period.end_date ? " · ပြီးဆုံး " + escapeHtml(formatDate(period.end_date)) : "") + '</p>' + (notes ? '<p>' + escapeHtml(notes) + '</p>' : '') + '</div><div class="period-actions"><button class="mini-button" type="button" data-delete-period="' + escapeHtml(period.id) + '" aria-label="မှတ်တမ်းဖျက်ရန်">×</button></div></article>';
    }).join("");
  }
  function openProfileModal() {
    const p = state.profile || {};
    $("display-name-input").value = p.display_name || "";
    $("cycle-length-input").value = p.cycle_length_days || 28;
    $("period-length-input").value = p.period_length_days || 5;
    $("last-period-input").value = p.last_period_start || "";
    const gender = p.gender || "";
    document.querySelectorAll('input[name="gender"]').forEach(input => { input.checked = input.value === gender; input.required = !gender; });
    const syncGenderFields = (selected) => {
      const male = selected === "male";
      $("female-profile-fields").classList.toggle("hidden", male);
      ["cycle-length-input", "period-length-input"].forEach(id => { $(id).required = !male; });
    };
    syncGenderFields(gender);
    document.querySelectorAll('input[name="gender"]').forEach(input => input.onchange = () => syncGenderFields(input.value));
    $("last-period-input").max = dateToday();
    openModal("profile-modal");
  }
  function openPeriodModal() {
    $("period-form").reset();
    $("period-start-input").max = dateToday();
    $("period-end-input").max = dateToday();
    $("period-start-input").value = state.profile && state.profile.last_period_start || dateToday();
    openModal("period-modal");
  }
  async function refreshAll() {
    await loadData();
  }
  async function submitProfile(event) {
    event.preventDefault();
    clearError("profile-form-error");
    const form = $("profile-form");
    setBusy(form, true, "သိမ်းနေသည်…");
    const selectedGender = form.querySelector('input[name="gender"]:checked');
    const gender = selectedGender ? selectedGender.value : (state.profile && state.profile.gender);
    if (!gender) { showError("profile-form-error", "Female သို့မဟုတ် Male ကို ရွေးချယ်ပါ။"); setBusy(form, false); return; }
    const body = { displayName: $("display-name-input").value.trim() || null, gender };
    if (gender === "female") {
      body.cycleLengthDays = Number($("cycle-length-input").value);
      body.periodLengthDays = Number($("period-length-input").value);
    }
    const lastPeriodStart = gender === "female" ? $("last-period-input").value : "";
    if (lastPeriodStart) body.lastPeriodStart = lastPeriodStart;
    try {
      await api("/api/profile", { method: "PATCH", body });
      if (lastPeriodStart) {
        const existing = state.periods.some(item => item.start_date === lastPeriodStart);
        if (!existing) {
          try { await api("/api/periods", { method: "POST", body: { startDate: lastPeriodStart } }); }
          catch (error) {
            if (!String(error.message).includes("already exists")) throw error;
          }
        }
      }
      closeModal("profile-modal");
      await refreshAll();
      haptic("success");
      showToast("ပရိုဖိုင် သိမ်းပြီးပါပြီ။");
    } catch (error) {
      showError("profile-form-error", error.message || "သိမ်းမရပါ။ ပြန်ကြိုးစားပါ။");
    } finally {
      setBusy(form, false);
    }
  }
  async function submitPeriod(event) {
    event.preventDefault();
    clearError("period-form-error");
    const form = $("period-form");
    setBusy(form, true, "သိမ်းနေသည်…");
    const body = {
      startDate: $("period-start-input").value,
      flow: $("period-flow-input").value || null,
      notes: $("period-notes-input").value.trim() || null
    };
    const endDate = $("period-end-input").value;
    if (endDate) body.endDate = endDate;
    try {
      await api("/api/periods", { method: "POST", body });
      closeModal("period-modal");
      await refreshAll();
      haptic("success");
      showToast("ရာသီမှတ်တမ်း သိမ်းပြီးပါပြီ။");
    } catch (error) {
      showError("period-form-error", error.message || "မှတ်တမ်းသိမ်းမရပါ။ ပြန်ကြိုးစားပါ။");
    } finally {
      setBusy(form, false);
    }
  }
  async function deletePeriod(id) {
    if (!window.confirm("ဒီရာသီမှတ်တမ်းကို အပြီးဖျက်မှာ သေချာပါသလား။")) return;
    try {
      await api("/api/periods/" + encodeURIComponent(id), { method: "DELETE" });
      await refreshAll();
      showToast("မှတ်တမ်းဖျက်ပြီးပါပြီ။");
    } catch (error) {
      showToast(error.message || "မှတ်တမ်းဖျက်မရပါ။");
    }
  }
  async function deleteAccount() {
    const confirmed = window.confirm(
      "သင့် Her days အကောင့်၊ ပရိုဖိုင်နှင့် ရာသီမှတ်တမ်းအားလုံးကို အပြီးဖျက်မှာ သေချာပါသလား? ဒီလုပ်ဆောင်ချက်ကို ပြန်ပြင်၍ မရပါ။"
    );
    if (!confirmed) return;
    const button = $("delete-account-button");
    button.disabled = true;
    button.textContent = "ဖျက်နေသည်…";
    try {
      await api("/api/account", { method: "DELETE", body: { confirm: "DELETE MY DATA" } });
      state.token = "";
      state.profile = null;
      state.periods = [];
      state.predictions = null;
      sessionStorage.removeItem(tokenKey);
      showNotice();
      showToast("သင့်အကောင့်နှင့် ဆက်စပ်ဒေတာများကို ဖျက်ပြီးပါပြီ။");
    } catch (error) {
      showToast(error.message || "အကောင့်ဖျက်မရပါ။ ပြန်ကြိုးစားပါ။");
      button.disabled = false;
      button.textContent = "အကောင့်နှင့် ဒေတာအားလုံး ဖျက်ရန်";
    }
  }
  async function exportData() {
    const button = $("export-button");
    button.disabled = true;
    button.textContent = "Export လုပ်နေသည်…";
    try {
      const data = await api("/api/export");
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "her-days-data-export.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast("ဒေတာ Export လုပ်ပြီးပါပြီ။");
    } catch (error) {
      showToast(error.message || "Export မလုပ်နိုင်ပါ။");
    } finally {
      button.disabled = false;
      button.textContent = "ကိုယ့်ဒေတာ Export လုပ်ရန်";
    }
  }
  function navigate(target) {
    const map = { home: "app-view", predictions: "prediction-card", fertility: "fertility-tools-section", pregnancy: "pregnancy-tracker-section", periods: "period-list", profile: "profile-name" };
    haptic('selection');
    document.querySelectorAll('.nav-item').forEach(button => {
      const active = button.dataset.target === target;
      button.classList.toggle('active', active);
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    if (target === "profile") {
      openProfileModal();
      return;
    }
    const el = $(map[target]);
    if (target === "home") window.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" });
    else if (el) el.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
  }
  function bindEvents() {
    ['prev','next'].forEach(direction => $('calendar-' + direction).addEventListener('click', () => {
      const next = new Date(Date.UTC(calendarYear, calendarMonth + (direction === 'prev' ? -1 : 1), 1));
      calendarYear = next.getUTCFullYear(); calendarMonth = next.getUTCMonth();
      renderCalendar(); haptic('selection');
    }));
    syncSafeArea();
    if (tg?.isVersionAtLeast?.('6.1')) tg.BackButton?.onClick(() => {
      const modal = document.querySelector('.modal:not(.hidden)');
      if (modal) closeModal(modal.id);
    });
    tg?.onEvent?.('safeAreaChanged', syncSafeArea);
    tg?.onEvent?.('contentSafeAreaChanged', syncSafeArea);
    $('edit-profile-button').addEventListener("click", openProfileModal);
    $("add-period-button").addEventListener("click", openPeriodModal);
    $("profile-form").addEventListener("submit", submitProfile);
    $("period-form").addEventListener("submit", submitPeriod);
    $("export-button").addEventListener("click", exportData);
    $("delete-account-button").addEventListener("click", deleteAccount);
    $("create-partner-invite").addEventListener("click", createPartnerInvite);
    $("partner-accept-form").addEventListener("submit", acceptPartnerInvite);
    $("partner-list").addEventListener("change", event => {
      const period = event.target.closest("[data-share-partner]");
      const pregnancy = event.target.closest("[data-share-pregnancy]");
      const notify = event.target.closest("[data-pregnancy-notifications]");
      if (period) togglePartnerSharing(period.dataset.sharePartner, period.checked);
      if (pregnancy) togglePregnancySharing(pregnancy.dataset.sharePregnancy, pregnancy.checked);
      if (notify) togglePregnancyNotifications(notify.dataset.pregnancyNotifications, notify.checked);
    });
    $("partner-list").addEventListener("click", event => {
      const remove = event.target.closest("[data-remove-partner]");
      const view = event.target.closest("[data-view-shared]");
      const viewPregnancy = event.target.closest("[data-view-pregnancy]");
      if (remove) removePartner(remove.dataset.removePartner);
      if (view) viewSharedPeriods(view.dataset.viewShared);
      if (viewPregnancy) viewSharedPregnancy(viewPregnancy.dataset.viewPregnancy);
    });
    $("logout-button").addEventListener("click", async () => {
      const button = $("logout-button");
      button.disabled = true;
      try {
        if (state.token) await api("/api/auth/revoke", { method: "POST" });
      } catch (_) {
        // Local sign-out must still work if the network is unavailable.
      } finally {
        state.token = "";
        state.profile = null;
        state.periods = [];
        state.predictions = null;
        sessionStorage.removeItem(tokenKey);
        button.disabled = false;
        showNotice();
      }
    });
    document.querySelectorAll("[data-close]").forEach(el => el.addEventListener("click", () => closeModal(el.dataset.close)));
    document.querySelectorAll(".nav-item").forEach(el => el.addEventListener("click", () => navigate(el.dataset.target)));
    $("period-list").addEventListener("click", event => {
      const button = event.target.closest("[data-delete-period]");
      if (button) deletePeriod(button.dataset.deletePeriod);
    });
    $("period-start-input").addEventListener("change", () => {
      $("period-end-input").min = $("period-start-input").value;
      if ($("period-end-input").value && $("period-end-input").value < $("period-start-input").value) $("period-end-input").value = "";
    });
    document.addEventListener("keydown", event => {
      if (event.key === 'Tab') {
        const modal = document.querySelector('.modal:not(.hidden)');
        if (modal) {
          const controls = Array.from(modal.querySelectorAll('button, input, select, textarea, a[href]')).filter(el => !el.disabled && el.getClientRects().length);
          const first = controls[0], last = controls[controls.length - 1];
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
      }
      if (event.key === "Escape") document.querySelectorAll(".modal:not(.hidden)").forEach(el => closeModal(el.id));
    });
  }
  async function start() {
    bindEvents();
    if (!tg || !tg.initData) {
      showNotice();
      return;
    }
    try {
      setStatus("အတည်ပြုနေသည်", "");
      const authenticated = await authenticate();
      if (!authenticated) return;
      await loadData();
    } catch (error) {
      $("loading-view").classList.add("hidden");
      setStatus("ချိတ်ဆက်မှု မအောင်မြင်", "error");
      $("telegram-required").classList.remove("hidden");
      $("telegram-required").querySelector("h1").textContent = "ချိတ်ဆက်မရသေးပါ";
      $("telegram-required").querySelector("p").textContent = error.message || "API ကို ချိတ်ဆက်မရပါ။ Bot token, WebApp auth နဲ့ Cloudflare settings ကို စစ်ဆေးပါ။";
      $("telegram-required").querySelector("a").textContent = "Bot ပြန်ဖွင့်ရန်";
    }
  }
  start();
})();
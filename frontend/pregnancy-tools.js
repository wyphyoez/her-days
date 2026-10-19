(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const DAY = 86400000;
  const todayISO = () => {
    const d = new Date();
    return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-");
  };
  const validDate = (s) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s || "")) return null;
    const d = new Date(s + "T12:00:00");
    return Number.isNaN(d.getTime()) || d.toISOString().slice(0,10) !== s ? null : d;
  };
  const addDays = (s, n) => {
    const d = validDate(s);
    if (!d) return "";
    d.setDate(d.getDate()+n);
    return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-");
  };
  const diffDays = (a,b) => Math.round((validDate(b)-validDate(a))/DAY);
  const fmt = (s) => {
    const d = validDate(s);
    return d ? new Intl.DateTimeFormat("my-MM", {year:"numeric",month:"short",day:"numeric"}).format(d) : "—";
  };
  const row = (label, value) => '<div class="fertility-result-row"><span>' + label + '</span><strong>' + value + '</strong></div>';
  const empty = (message) => '<p class="muted">' + message + '</p>';
  function renderOvulation() {
    const lmp = $("fertility-lmp").value;
    const cycle = Number($("fertility-cycle-length").value);
    const start = validDate(lmp);
    if (!start || lmp > todayISO() || !Number.isInteger(cycle) || cycle < 15 || cycle > 60) {
      $("fertility-result").innerHTML = empty("မှန်ကန်သော LMP ရက်နှင့် စက်ဝန်း 15–60 ရက်အတွင်း ထည့်ပါ။");
      return;
    }
    const ov = addDays(lmp, cycle - 14);
    $("fertility-result").innerHTML = row("ခန့်မှန်း Ovulation", fmt(ov)) +
      row("Fertile Window", fmt(addDays(ov,-5)) + " – " + fmt(addDays(ov,1))) +
      row("နောက်ရာသီ ခန့်မှန်းရက်", fmt(addDays(lmp,cycle))) +
      '<p class="field-hint">ဤရက်များသည် စက်ဝန်းပုံမှန်ဖြစ်သည်ဟု ယူဆထားသော ခန့်မှန်းချက်များသာ ဖြစ်ပါတယ်။</p>';
  }
  function gestation(lmp) {
    const elapsed = diffDays(lmp, todayISO());
    if (elapsed < 0) return {weeks:"—", note:"LMP သည် အနာဂတ်ရက် မဖြစ်ရပါ။"};
    return {weeks:Math.floor(elapsed/7) + " ပတ် " + (elapsed%7) + " ရက်", note:"LMP အပေါ်အခြေခံသည့် ခန့်မှန်းချက်"};
  }
  function renderConception() {
    const date = $("conception-date").value;
    if (!date) {
      $("conception-result").innerHTML = empty("Conception date ထည့်ပါက ရလဒ်ပြပါမယ်။");
      return;
    }
    if (!validDate(date) || date > todayISO()) {
      $("conception-result").innerHTML = empty("လက်ရှိနေ့ထက် နောက်မကျသော မှန်ကန်သည့်ရက်ကို ထည့်ပါ။");
      return;
    }
    const due = addDays(date,266);
    const likelyLmp = addDays(date,-14);
    const g = gestation(likelyLmp);
    $("conception-result").innerHTML = row("ခန့်မှန်း Due Date",fmt(due)) +
      row("ခန့်မှန်းကိုယ်ဝန်အရွယ်",g.weeks) +
      '<p class="field-hint">Conception date သည် ခန့်မှန်းဖြစ်နိုင်ပြီး ကိုယ်ဝန်အရွယ်ကို LMP အပေါ်မူတည်၍ တွက်ထားပါတယ်။</p>';
  }
  function renderDue() {
    const lmp = $("due-lmp").value;
    const transfer = $("ivf-transfer-date").value;
    let due = "";
    let basis = "";
    if (lmp && transfer) {
      $("due-date-result").innerHTML = empty("LMP သို့မဟုတ် IVF transfer ရက် တစ်ခုတည်းကိုသာ ထည့်ပါ။");
      return;
    }
    if (lmp) {
      if (!validDate(lmp) || lmp > todayISO()) {
        $("due-date-result").innerHTML = empty("မှန်ကန်သော LMP ရက်ကို ထည့်ပါ။");
        return;
      }
      due = addDays(lmp,280);
      basis = "LMP အပေါ်အခြေခံထားသည်";
    } else if (transfer) {
      if (!validDate(transfer) || transfer > todayISO()) {
        $("due-date-result").innerHTML = empty("မှန်ကန်သော IVF transfer ရက်ကို ထည့်ပါ။");
        return;
      }
      const age = Number($("ivf-embryo-age").value);
      due = addDays(transfer,266-age);
      basis = "IVF embryo transfer ရက်အပေါ်အခြေခံထားသည်";
    } else {
      $("due-date-result").innerHTML = empty("LMP သို့မဟုတ် IVF transfer ရက် တစ်ခု ထည့်ပါ။");
      return;
    }
    $("due-date-result").innerHTML = row("Estimated Due Date",fmt(due)) +
      '<p class="field-hint">' + basis + '. ဆေးခန်းမှ သတ်မှတ်ပေးသောရက်နှင့် ကွာခြားနိုင်ပါတယ်။</p>';
  }
  function init() {
    if (!$("fertility-tools-section")) return;
    const profileLmp = $("last-period-input");
    const cycleInput = $("cycle-length-input");
    if (profileLmp && profileLmp.value) $("fertility-lmp").value = profileLmp.value;
    if (cycleInput && cycleInput.value) $("fertility-cycle-length").value = cycleInput.value;
    ["fertility-lmp","fertility-cycle-length"].forEach(id => $(id).addEventListener("input",renderOvulation));
    $("conception-date").addEventListener("input",renderConception);
    ["due-lmp","ivf-transfer-date","ivf-embryo-age"].forEach(id => $(id).addEventListener("input",renderDue));
    $("fertility-lmp").addEventListener("change",renderOvulation);
    $("due-lmp").addEventListener("change",renderDue);
    $("ivf-transfer-date").addEventListener("change",renderDue);
    renderOvulation(); renderConception(); renderDue();
    document.addEventListener("change", (e) => {
      if (e.target && e.target.id === "last-period-input") {
        $("fertility-lmp").value = e.target.value;
        $("due-lmp").value = e.target.value;
        renderOvulation(); renderDue();
      }
      if (e.target && e.target.id === "cycle-length-input") {
        $("fertility-cycle-length").value = e.target.value;
        renderOvulation();
      }
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded",init);
  else init();
})();
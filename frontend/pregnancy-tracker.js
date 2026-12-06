(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const API_BASE = "https://her-days-api.wyphyoez.workers.dev";
  const TOKEN_KEY = "her-days-session-token";
  const DAY = 86400000;
  let appointments = [];
  const todayISO = () => { const d=new Date(); return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-"); };
  const parse = s => { if(!/^\d{4}-\d{2}-\d{2}$/.test(s||"")) return null; const d=new Date(s+"T12:00:00"); return Number.isNaN(d.getTime())||d.toISOString().slice(0,10)!==s?null:d; };
  const addDays = (s,n) => { const d=parse(s); if(!d)return ""; d.setDate(d.getDate()+n); return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-"); };
  const diff = (a,b) => Math.round((parse(b)-parse(a))/DAY);
  const fmt = s => { const d=parse(s); return d?new Intl.DateTimeFormat("my-MM",{year:"numeric",month:"short",day:"numeric"}).format(d):"—"; };
  const esc = s => String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  async function api(path,options={}) {
    const token=sessionStorage.getItem(TOKEN_KEY);
    if(!token) throw new Error("Session သက်တမ်းကုန်သွားပါပြီ။ Mini App ကို ပြန်ဖွင့်ပါ။");
    const headers={Accept:"application/json",Authorization:"Bearer "+token,...(options.headers||{})};
    if(options.body!==undefined) headers["Content-Type"]="application/json";
    const res=await fetch(API_BASE+path,{...options,headers,body:options.body===undefined?undefined:JSON.stringify(options.body)});
    let data={}; try{data=await res.json();}catch(_){}
    if(!res.ok) throw new Error(data.error||data.message||("Request failed ("+res.status+")"));
    return data;
  }
  const milestones = [
    [4,"အစောပိုင်းဖွံ့ဖြိုးမှု","ကိုယ်ဝန်အစောပိုင်းတွင် သန္ဓေသားဖွံ့ဖြိုးမှု စတင်နေပါတယ်။"],
    [8,"အစောပိုင်းဖွံ့ဖြိုးမှု","အဓိကကိုယ်အင်္ဂါအစိတ်အပိုင်းများ ဖွံ့ဖြိုးလာနေတဲ့ အဆင့်ဖြစ်ပါတယ်။"],
    [12,"ပထမ Trimester အဆုံးနီးပါး","ပထမသုံးလပတ်အတွင်း ဖွံ့ဖြိုးမှု အလျင်အမြန်ဖြစ်နေပါတယ်။"],
    [16,"ဒုတိယ Trimester","ကလေး၏ အရိုးနှင့် လှုပ်ရှားမှုများ ဆက်လက်ဖွံ့ဖြိုးနေပါတယ်။"],
    [20,"ကိုယ်ဝန်အလယ်ပိုင်း","ဆရာဝန်က အကြံပြုပါက အလယ်ပိုင်း ultrasound စစ်ဆေးမှုကို မေးမြန်းနိုင်ပါတယ်။"],
    [24,"ဒုတိယ Trimester နောက်ပိုင်း","ကလေး၏ အာရုံခံစနစ်နှင့် အဆုတ်များ ဆက်လက်ဖွံ့ဖြိုးနေပါတယ်။"],
    [28,"တတိယ Trimester","ကလေးအလေးချိန်နှင့် ဦးနှောက်ဖွံ့ဖြိုးမှု ဆက်လက်တိုးတက်နေပါတယ်။"],
    [32,"တတိယ Trimester","ကလေးသည် မွေးဖွားရန်အတွက် ကိုယ်အနေအထား ပြောင်းလဲနိုင်ပါတယ်။"],
    [36,"မွေးဖွားရန် နီးလာပြီ","မွေးဖွားမည့်အစီအစဉ်နှင့် ဆေးရုံသွားရန်လိုအပ်ချက်များကို ဆရာဝန်နှင့် ဆွေးနွေးပါ။"],
    [40,"ခန့်မှန်းမွေးဖွားရက်","Due date သည် ခန့်မှန်းရက်သာဖြစ်ပြီး မွေးဖွားရက်အတိအကျ မဟုတ်ပါ။"]
  ];
  function milestone(week) { let result=milestones[0]; for(const item of milestones) if(item[0]<=week) result=item; return result; }
  function resolveLmp() {
    const lmp=$("pregnancy-lmp").value, edd=$("pregnancy-edd").value;
    if(lmp && edd) return {error:"LMP သို့မဟုတ် Due Date တစ်ခုတည်းကိုသာ ထည့်ပါ။"};
    if(lmp) { if(!parse(lmp)||lmp>todayISO()) return {error:"မှန်ကန်သော LMP ရက်ကို ထည့်ပါ။"}; return {lmp,edd:addDays(lmp,280)}; }
    if(edd) { if(!parse(edd)||edd<todayISO()) return {error:"Due Date သည် ယနေ့ရက် သို့မဟုတ် အနာဂတ်ရက် ဖြစ်ရပါမယ်။"}; return {lmp:addDays(edd,-280),edd}; }
    return {};
  }
  function renderTracker() {
    const data=resolveLmp();
    if(data.error) { $("pregnancy-overview").innerHTML='<p class="muted">'+esc(data.error)+'</p>'; $("baby-development").innerHTML='<p class="muted">ရက်စွဲကို ပြင်ဆင်ပြီး ပြန်ကြည့်ပါ။</p>'; return; }
    if(!data.lmp) { $("pregnancy-overview").innerHTML='<p class="muted">LMP သို့မဟုတ် Due Date ထည့်ပါက ကိုယ်ဝန်အရွယ်ကို ပြသပေးပါမယ်။</p>'; $("baby-development").innerHTML='<p class="muted">ကိုယ်ဝန်အပတ်တွက်ချက်ပြီးမှ အချက်အလက်ပြသပါမယ်။</p>'; return; }
    const days=diff(data.lmp,todayISO());
    if(days<0||days>315) { $("pregnancy-overview").innerHTML='<p class="muted">ထည့်ထားသောရက်စွဲကို စစ်ဆေးပါ။ ဤ Tracker သည် LMP မှ 45 ပတ်အထိသာ တွက်ချက်ပေးပါတယ်။</p>'; $("baby-development").innerHTML='<p class="muted">ရက်စွဲကို ပြင်ဆင်ပြီး ပြန်ကြည့်ပါ။</p>'; return; }
    const week=Math.floor(days/7),day=days%7,trimester=week<14?"ပထမ Trimester":week<28?"ဒုတိယ Trimester":"တတိယ Trimester",remaining=diff(todayISO(),data.edd),pct=Math.min(100,Math.max(0,Math.round(days/280*100)));
    $("pregnancy-overview").innerHTML='<p class="pregnancy-week-number">'+week+' ပတ် '+day+' ရက်</p><p class="muted">'+trimester+'</p><div class="pregnancy-progress" role="progressbar" aria-label="ကိုယ်ဝန်တိုးတက်မှု" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+pct+'"><span style="width:'+pct+'%"></span></div><div class="pregnancy-metrics"><div class="pregnancy-metric"><span>ခန့်မှန်းမွေးဖွားရက်</span><strong>'+fmt(data.edd)+'</strong></div><div class="pregnancy-metric"><span>Due Date အထိ</span><strong>'+(remaining>=0?remaining+" ရက်":"Due Date ကျော်လွန်နေပါပြီ")+'</strong></div></div>';
    const m=milestone(week); $("baby-development").innerHTML='<h4>Week '+week+': '+esc(m[1])+'</h4><p>'+esc(m[2])+'</p><p class="field-hint">တစ်ဦးချင်းစီ၏ ဖွံ့ဖြိုးမှုကွာခြားနိုင်ပါတယ်။ ကိုယ်ရေးကိုယ်တာဆေးဘက်ဆိုင်ရာမေးခွန်းများကို ဆရာဝန်နှင့် ဆွေးနွေးပါ။</p>';
  }
  function getProfilePayload() {
    return {lmpDate:$("pregnancy-lmp").value||null,dueDate:$("pregnancy-edd").value||null,conceptionDate:$("conception-date").value||null,ivfTransferDate:$("ivf-transfer-date").value||null,ivfEmbryoAge:Number($("ivf-embryo-age").value)||5};
  }
  async function savePregnancyProfile() {
    const payload=getProfilePayload();
    if(payload.lmpDate&&payload.dueDate) throw new Error("LMP သို့မဟုတ် Due Date တစ်ခုတည်းကိုသာ ထည့်ပါ။");
    if(payload.ivfTransferDate&&(payload.lmpDate||payload.dueDate)) throw new Error("IVF Transfer ရက်နဲ့ LMP/Due Date ကို တစ်ပြိုင်နက် မထည့်ပါနဲ့။");
    await api("/api/pregnancy/profile",{method:"PUT",body:payload});
  }
  function renderAppointments() {
    appointments.sort((a,b)=>a.appointment_date.localeCompare(b.appointment_date));
    if(!appointments.length) { $("prenatal-appointments").innerHTML='<p class="muted">ချိန်းဆိုမှု မရှိသေးပါ။</p>'; return; }
    $("prenatal-appointments").innerHTML=appointments.map(x=>'<article class="prenatal-appointment"><div class="prenatal-appointment-top"><div><strong>'+esc(x.title)+'</strong><p>'+fmt(x.appointment_date)+(x.appointment_date<todayISO()?' · ပြီးခဲ့သည်':x.appointment_date===todayISO()?' · ယနေ့':'')+'</p></div></div>'+(x.notes?'<p>'+esc(x.notes)+'</p>':'')+'<div class="prenatal-actions"><button type="button" data-calendar="'+esc(x.id)+'">Calendar ထဲထည့်ရန်</button><button type="button" data-delete-appointment="'+esc(x.id)+'">ဖျက်ရန်</button></div></article>').join("");
  }
  function makeCalendarFile(item) {
    const date=item.appointment_date.replace(/-/g,""),stamp=date+"T090000",end=date+"T093000";
    const ics=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Her days//Prenatal Planner//EN","BEGIN:VEVENT","UID:"+item.id+"@her-days","DTSTAMP:"+new Date().toISOString().replace(/[-:]/g,"").replace(/\.\d{3}/,""),"DTSTART:"+stamp,"DTEND:"+end,"SUMMARY:"+item.title.replace(/[\\,;]/g,"\\$&"),"DESCRIPTION:"+String(item.notes||"").replace(/\r?\n/g,"\\n").replace(/[\\,;]/g,"\\$&"),"END:VEVENT","END:VCALENDAR"].join("\r\n");
    const url=URL.createObjectURL(new Blob([ics],{type:"text/calendar;charset=utf-8"})); const a=document.createElement("a"); a.href=url; a.download="her-days-appointment-"+date+".ics"; a.click(); URL.revokeObjectURL(url);
  }
  async function loadAll() {
    $("prenatal-appointments").innerHTML='<p class="muted">Server မှ အချက်အလက်များကို ဖတ်နေသည်…</p>';
    const [profileResult, appointmentsResult]=await Promise.all([api("/api/pregnancy/profile"),api("/api/prenatal/appointments")]);
    const p=profileResult.profile||{};
    $("pregnancy-lmp").value=p.lmp_date||"";
    $("pregnancy-edd").value=p.due_date||"";
    $("conception-date").value=p.conception_date||"";
    $("ivf-transfer-date").value=p.ivf_transfer_date||"";
    $("ivf-embryo-age").value=String(p.ivf_embryo_age||5);
    appointments=appointmentsResult.appointments||[];
    renderTracker(); renderAppointments();
  }
  function bind() {
    ["pregnancy-lmp","pregnancy-edd","conception-date","ivf-transfer-date","ivf-embryo-age"].forEach(id=>$(id).addEventListener("change",async e=>{
      const other=id==="pregnancy-lmp"?"pregnancy-edd":id==="pregnancy-edd"?"pregnancy-lmp":null;
      if(other&&e.target.value) $(other).value="";
      renderTracker();
      try { await savePregnancyProfile(); if(window.showToast) window.showToast("Pregnancy အချက်အလက်ကို Server မှာ သိမ်းပြီးပါပြီ။"); }
      catch(error) { if(window.showToast) window.showToast(error.message||"Pregnancy အချက်အလက် သိမ်းမရပါ။"); }
    }));
    $("prenatal-form").addEventListener("submit",async e=>{
      e.preventDefault();
      const title=$("prenatal-title").value.trim(),date=$("prenatal-date").value,notes=$("prenatal-notes").value.trim();
      if(!title||!parse(date)||date<todayISO()) { if(window.showToast) window.showToast("ချိန်းဆိုမှုအမည်နဲ့ ယနေ့ သို့မဟုတ် အနာဂတ်ရက်ကို ထည့်ပါ။"); return; }
      const button=$("prenatal-form").querySelector('button[type="submit"]'); button.disabled=true;
      try {
        await api("/api/prenatal/appointments",{method:"POST",body:{title,date,notes}});
        $("prenatal-form").reset(); const data=await api("/api/prenatal/appointments"); appointments=data.appointments||[]; renderAppointments();
        if(window.showToast) window.showToast("Appointment ကို Server မှာ သိမ်းပြီးပါပြီ။");
      } catch(error) { if(window.showToast) window.showToast(error.message||"Appointment သိမ်းမရပါ။"); }
      finally { button.disabled=false; }
    });
    $("prenatal-appointments").addEventListener("click",async e=>{
      const cal=e.target.closest("[data-calendar]"),del=e.target.closest("[data-delete-appointment]");
      if(cal){const item=appointments.find(x=>x.id===cal.dataset.calendar);if(item)makeCalendarFile(item);}
      if(del){
        try { await api("/api/prenatal/appointments/"+encodeURIComponent(del.dataset.deleteAppointment),{method:"DELETE"}); appointments=appointments.filter(x=>x.id!==del.dataset.deleteAppointment);renderAppointments();if(window.showToast)window.showToast("Appointment ဖျက်ပြီးပါပြီ။"); }
        catch(error){if(window.showToast)window.showToast(error.message||"Appointment ဖျက်မရပါ။");}
      }
    });
    const profileLmp=$("last-period-input");
    if(profileLmp) profileLmp.addEventListener("change",async()=>{
      if(profileLmp.value){$("pregnancy-lmp").value=profileLmp.value;$("pregnancy-edd").value="";renderTracker();try{await savePregnancyProfile();}catch(error){if(window.showToast)window.showToast(error.message||"Pregnancy အချက်အလက် သိမ်းမရပါ။");}}
    });
  }
  function init() {
    if(!$("pregnancy-tracker-section")) return;
    bind();
    loadAll().catch(error=>{
      $("pregnancy-overview").innerHTML='<p class="form-error">'+esc(error.message||"Server မှ အချက်အလက်ဖတ်မရပါ။")+'</p>';
      $("prenatal-appointments").innerHTML='<p class="form-error">Server နဲ့ မချိတ်ဆက်နိုင်ပါ။ ပြန်ဖွင့်ပြီး စမ်းကြည့်ပါ။</p>';
    });
  }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",init); else init();
})();
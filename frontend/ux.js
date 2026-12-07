/* Presentation helpers only. Predictions always come from the existing Worker. */
var HerDaysUX = (() => {
  const dayMs = 86400000;
  function dateValue(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return null;
    const time = Date.parse(value + 'T00:00:00Z');
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : null;
  }
  function cycleDay(start, today) {
    const a = dateValue(start), b = dateValue(today);
    return a === null || b === null || a > b ? null : Math.floor((b - a) / dayMs) + 1;
  }
  function dateKind(date, periods, prediction) {
    if ((periods || []).some(p => p.start_date <= date && date <= (p.end_date || p.start_date))) return 'recorded';
    if (!prediction || !prediction.available) return '';
    if (date === prediction.nextPeriod) return 'predicted';
    if (date === prediction.ovulation) return 'ovulation';
    if (prediction.fertileStart <= date && date <= prediction.fertileEnd) return 'fertile';
    return '';
  }
  function calendarDays(year, month) {
    const first = new Date(Date.UTC(year, month, 1));
    const count = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return { offset: (first.getUTCDay() + 6) % 7, days: Array.from({length: count}, (_, i) => new Date(Date.UTC(year, month, i + 1)).toISOString().slice(0,10)) };
  }
  return { cycleDay, dateKind, calendarDays };
})();

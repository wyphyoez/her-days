export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isValidPeriodDate(value: string, today: string): boolean {
  return isIsoDate(value) && isIsoDate(today) && value <= today;
}

export function isValidPeriodEndDate(startDate: string, endDate: string, today: string): boolean {
  return isIsoDate(startDate)
    && isIsoDate(endDate)
    && isIsoDate(today)
    && endDate >= startDate
    && endDate <= today;
}

export function addDays(value: string, days: number): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function daysBetween(start: string, end: string): number {
  return Math.round(
    (new Date(`${end}T00:00:00Z`).getTime() - new Date(`${start}T00:00:00Z`).getTime()) / 86400000
  );
}

export function calculateCyclePredictions(lastPeriodStart: string, cycleLengthDays: number) {
  const cycle = Number.isInteger(cycleLengthDays) && cycleLengthDays >= 15 && cycleLengthDays <= 60
    ? cycleLengthDays
    : 28;
  const nextPeriod = addDays(lastPeriodStart, cycle);
  const ovulation = addDays(nextPeriod, -14);
  return {
    nextPeriod,
    ovulation,
    fertileStart: addDays(ovulation, -5),
    fertileEnd: addDays(ovulation, 1)
  };
}

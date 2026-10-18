import { calculateCyclePredictions, estimateCycleLength, isIsoDate, daysBetween } from "./domain/cycle";

export function getPredictedNextPeriodStart(lastPeriodStart: string | null, fallbackCycleLength: number, historicalStarts: string[] = []): string | null {
  if (!lastPeriodStart || !isIsoDate(lastPeriodStart)) return null;
  const cycleLength = estimateCycleLength([lastPeriodStart, ...historicalStarts], fallbackCycleLength);
  return calculateCyclePredictions(lastPeriodStart, cycleLength).nextPeriod;
}

export function isUpcomingReminderDue(today: string, predictedStart: string): boolean {
  return isIsoDate(today) && isIsoDate(predictedStart) && daysBetween(today, predictedStart) === 1;
}

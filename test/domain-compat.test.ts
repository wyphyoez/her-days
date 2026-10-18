import { describe, expect, it } from "vitest";
import {
  addDays,
  calculateCyclePredictions,
  daysBetween,
  estimateCycleLength,
  isIsoDate,
  isValidPeriodDate,
  isValidPeriodEndDate
} from "../src/domain";

describe("domain compatibility exports", () => {
  it("re-exports the cycle domain API for existing imports", () => {
    expect(addDays("2026-12-30", 4)).toBe("2027-01-03");
    expect(calculateCyclePredictions("2026-10-01", 28).nextPeriod).toBe("2026-10-29");
    expect(daysBetween("2026-10-01", "2026-10-17")).toBe(16);
    expect(estimateCycleLength(["2026-10-01", "2026-09-03"], 30)).toBe(28);
    expect(isIsoDate("2026-10-17")).toBe(true);
    expect(isValidPeriodDate("2026-10-17", "2026-10-17")).toBe(true);
    expect(isValidPeriodEndDate("2026-10-10", "2026-10-15", "2026-10-17")).toBe(true);
  });
});

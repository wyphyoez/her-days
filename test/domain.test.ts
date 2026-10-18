import { describe, expect, it } from "vitest";
import { addDays, calculateCyclePredictions, daysBetween, estimateCycleLength, isIsoDate, isValidPeriodDate, isValidPeriodEndDate } from "../src/domain/cycle";

describe("date validation", () => {
  it("accepts valid ISO dates and rejects impossible dates", () => {
    expect(isIsoDate("2026-10-17")).toBe(true);
    expect(isIsoDate("2026-02-29")).toBe(false);
    expect(isIsoDate("2026-13-01")).toBe(false);
    expect(isIsoDate("17-10-2026")).toBe(false);
  });

  it("allows dates up to today and rejects future dates", () => {
    expect(isValidPeriodDate("2026-10-16", "2026-10-17")).toBe(true);
    expect(isValidPeriodDate("2026-10-17", "2026-10-17")).toBe(true);
    expect(isValidPeriodDate("2026-10-18", "2026-10-17")).toBe(false);
    expect(isValidPeriodDate("not-a-date", "2026-10-17")).toBe(false);
  });

  it("validates period end dates against the start date and today", () => {
    expect(isValidPeriodEndDate("2026-10-10", "2026-10-15", "2026-10-17")).toBe(true);
    expect(isValidPeriodEndDate("2026-10-10", "2026-10-09", "2026-10-17")).toBe(false);
    expect(isValidPeriodEndDate("2026-10-10", "2026-10-18", "2026-10-17")).toBe(false);
    expect(isValidPeriodEndDate("invalid", "2026-10-15", "2026-10-17")).toBe(false);
  });
});

describe("cycle date calculations", () => {
  it("adds days across month and year boundaries", () => {
    expect(addDays("2026-12-30", 4)).toBe("2027-01-03");
  });

  it("calculates expected dates for a 28-day cycle", () => {
    expect(calculateCyclePredictions("2026-10-01", 28)).toEqual({
      nextPeriod: "2026-10-29",
      ovulation: "2026-10-15",
      fertileStart: "2026-10-10",
      fertileEnd: "2026-10-16"
    });
  });

  it("falls back to a safe default for an invalid cycle length", () => {
    expect(calculateCyclePredictions("2026-10-01", 0).nextPeriod).toBe("2026-10-29");
  });

  it("calculates day differences accurately", () => {
    expect(daysBetween("2026-10-01", "2026-10-17")).toBe(16);
  });

  it("uses the median of recent valid cycle intervals", () => {
    expect(estimateCycleLength(
      ["2026-10-01", "2026-09-03", "2026-08-06", "2026-07-09"],
      30
    )).toBe(28);
  });

  it("falls back to profile cycle length when history has no valid intervals", () => {
    expect(estimateCycleLength(["2026-10-01"], 31)).toBe(31);
    expect(estimateCycleLength(["2026-10-01", "2026-10-05"], 31)).toBe(31);
  });

  it("ignores duplicate and invalid period start dates", () => {
    expect(estimateCycleLength(
      ["2026-10-01", "2026-10-01", "invalid", "2026-09-03"],
      29
    )).toBe(28);
  });
});

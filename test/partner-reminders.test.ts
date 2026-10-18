import { describe, expect, it } from "vitest";
import { getPredictedNextPeriodStart, isUpcomingReminderDue } from "../src/partner-reminders";

describe("partner period reminders", () => {
  it("predicts the next start using the profile cycle length when history is insufficient", () => {
    expect(getPredictedNextPeriodStart("2026-10-01", 28, [])).toBe("2026-10-29");
  });
  it("only marks the reminder due on the day before the predicted start", () => {
    expect(isUpcomingReminderDue("2026-10-28", "2026-10-29")).toBe(true);
    expect(isUpcomingReminderDue("2026-10-29", "2026-10-29")).toBe(false);
    expect(isUpcomingReminderDue("2026-10-27", "2026-10-29")).toBe(false);
  });
  it("does not predict or send reminders from invalid dates", () => {
    expect(getPredictedNextPeriodStart("not-a-date", 28, [])).toBeNull();
    expect(isUpcomingReminderDue("not-a-date", "2026-10-29")).toBe(false);
  });
});

import { describe, expect, it } from "@jest/globals";
import {
  MAX_CREDIT_GAP_SECONDS,
  addDays,
  creditSeconds,
  dayKey,
  daysBetweenInclusive,
  isValidDay,
  isValidTimeZone,
  startOfDay,
} from "../activity-time.util";

const IST = "Asia/Kolkata";

describe("activity time helpers", () => {
  describe("dayKey", () => {
    it("uses the company time zone, not UTC", () => {
      // 20:00 UTC on 14 Dec is 01:30 IST on 15 Dec.
      expect(dayKey(new Date("2026-12-14T20:00:00Z"), IST)).toBe("2026-12-15");
      expect(dayKey(new Date("2026-12-14T20:00:00Z"), "UTC")).toBe(
        "2026-12-14",
      );
    });
  });

  describe("startOfDay", () => {
    it("returns IST midnight as a UTC instant", () => {
      expect(startOfDay("2026-12-15", IST).toISOString()).toBe(
        "2026-12-14T18:30:00.000Z",
      );
    });

    it("handles a day on which the zone switches to daylight saving time", () => {
      // New York moves to UTC-4 at 02:00 on 8 March 2026; midnight is still UTC-5.
      expect(startOfDay("2026-03-08", "America/New_York").toISOString()).toBe(
        "2026-03-08T05:00:00.000Z",
      );
      expect(startOfDay("2026-03-09", "America/New_York").toISOString()).toBe(
        "2026-03-09T04:00:00.000Z",
      );
    });
  });

  describe("day arithmetic", () => {
    it("crosses month and year boundaries", () => {
      expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
      expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    });

    it("counts days inclusively", () => {
      expect(daysBetweenInclusive("2026-12-15", "2026-12-15")).toBe(1);
      expect(daysBetweenInclusive("2026-12-09", "2026-12-15")).toBe(7);
    });
  });

  describe("validation", () => {
    it("accepts real dates only", () => {
      expect(isValidDay("2026-12-15")).toBe(true);
      expect(isValidDay("2026-02-30")).toBe(false);
      expect(isValidDay("15-12-2026")).toBe(false);
    });

    it("recognises time zones", () => {
      expect(isValidTimeZone(IST)).toBe(true);
      expect(isValidTimeZone("Mars/Olympus")).toBe(false);
    });
  });

  describe("creditSeconds", () => {
    const now = new Date("2026-12-15T10:00:00Z");
    const secondsAgo = (s: number) => new Date(now.getTime() - s * 1000);

    it("credits nothing for the first heartbeat", () => {
      expect(creditSeconds(null, now)).toBe(0);
    });

    it("credits the gap between regular heartbeats", () => {
      expect(creditSeconds(secondsAgo(60), now)).toBe(60);
      expect(creditSeconds(secondsAgo(MAX_CREDIT_GAP_SECONDS), now)).toBe(
        MAX_CREDIT_GAP_SECONDS,
      );
    });

    it("credits nothing after an idle gap, a closed tab or a sleeping laptop", () => {
      expect(creditSeconds(secondsAgo(MAX_CREDIT_GAP_SECONDS + 1), now)).toBe(
        0,
      );
      expect(creditSeconds(secondsAgo(3 * 60 * 60), now)).toBe(0);
    });

    it("credits nothing if the clock went backwards", () => {
      expect(creditSeconds(secondsAgo(-30), now)).toBe(0);
    });
  });
});

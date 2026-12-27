import { describe, expect, it } from "vitest";

import { ageOn } from "@/lib/age";

describe("age", () => {
  const today = new Date(2026, 11, 27, 9, 30);

  it.each([
    ["on the birthday", 2008, 12, 27, 18],
    ["the day before it", 2008, 12, 28, 17],
    ["born on 29 February", 2008, 2, 29, 18],
    ["born tomorrow", 2026, 12, 28, -1],
  ])("%s", (_name, year, month, day, age) => {
    expect(ageOn(today, year, month, day)).toBe(age);
  });

  it.each([
    ["31 February", 2000, 2, 31],
    ["29 February in a year without one", 2001, 2, 29],
    ["month 13", 2000, 13, 1],
    ["day 0", 2000, 1, 0],
    ["an empty form", 0, 0, 0],
    ["a two-digit year", 90, 5, 5],
  ])("is unknown for %s", (_name, year, month, day) => {
    expect(ageOn(today, year, month, day)).toBeNull();
  });
});

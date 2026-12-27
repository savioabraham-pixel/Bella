import { expect, it } from "vitest";

import { whenOf } from "@/lib/when";

it.each([
  ["just now", new Date(2026, 11, 27, 9, 29), "Today"],
  ["a clock that runs ahead", new Date(2026, 11, 28, 0, 1), "Today"],
  ["late last night", new Date(2026, 11, 26, 23, 59), "Yesterday"],
  ["two days ago", new Date(2026, 11, 25, 23, 59), "25 Dec"],
  ["another year", new Date(2025, 11, 27, 9, 30), "27 Dec 2025"],
])("says when %s was", (_name, date, words) => {
  expect(whenOf(date, new Date(2026, 11, 27, 9, 30))).toBe(words);
});

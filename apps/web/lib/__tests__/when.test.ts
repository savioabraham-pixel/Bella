import { expect, it } from "vitest";

import { whenOf } from "@/lib/when";

it.each([
  ["just now", new Date(2026, 11, 27, 9, 29), "Today"],
  ["a clock that runs ahead", new Date(2026, 11, 28, 0, 1), "Today"],
  ["late last night", new Date(2026, 11, 26, 23, 59), "Yesterday"],
  ["a week ago", new Date(2026, 11, 20, 0, 0), "Previous 7 days"],
  ["longer ago", new Date(2026, 11, 19, 23, 59), "Older"],
])("puts %s under the right heading", (_name, date, heading) => {
  expect(whenOf(date, new Date(2026, 11, 27, 9, 30))).toBe(heading);
});

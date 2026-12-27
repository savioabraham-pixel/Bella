export const WHEN = ["Today", "Yesterday", "Previous 7 days", "Older"] as const;

/** The number of a calendar day where the person is. Not hours: a day can have 23 or 25. */
const dayOf = (date: Date) =>
  Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;

/** Which heading of the list a conversation belongs under. */
export function whenOf(date: Date, now: Date): (typeof WHEN)[number] {
  const days = dayOf(now) - dayOf(date);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  return days <= 7 ? "Previous 7 days" : "Older";
}

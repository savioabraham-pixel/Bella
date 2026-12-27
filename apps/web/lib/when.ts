/** The number of a calendar day where the person is. Not hours: a day can have 23 or 25. */
const dayOf = (date: Date) =>
  Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;

/** The day a conversation was last used, the way somebody would say it. */
export function whenOf(date: Date, now: Date): string {
  const days = dayOf(now) - dayOf(date);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  }).format(date);
}

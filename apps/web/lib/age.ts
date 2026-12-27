/** Google's Gemini terms do not allow a service that is open to anyone younger. */
export const MINIMUM_AGE = 18;

/** Full years lived by `today`, or null when there is no such date. */
export function ageOn(
  today: Date,
  year: number,
  month: number,
  day: number,
): number | null {
  const born = new Date(year, month - 1, day);
  // `Date` turns 31 February into 3 March instead of refusing it.
  if (born.getFullYear() !== year || born.getMonth() !== month - 1) return null;

  const birthday = new Date(today.getFullYear(), month - 1, day);
  return today.getFullYear() - year - (today < birthday ? 1 : 0);
}

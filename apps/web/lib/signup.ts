/**
 * A name in any script: letters and their marks, and what may stand between them. The two
 * escapes are the invisible joiners that Hindi and Marathi spelling needs. The API has the
 * same rule in `modules/me/schemas.py`.
 */
const NAME = /^[\p{M}\u{200c}\u{200d} .'’-]*\p{L}[\p{L}\p{M}\u{200c}\u{200d} .'’-]*$/u;

export const isName = (text: string) => NAME.test(text);

export function nameProblem(name: string, whenMissing: string): string | undefined {
  if (!name.trim()) return whenMissing;
  if (!isName(name)) return "Use letters, spaces, hyphens and apostrophes only";
}

export const GENDERS = {
  female: "Female",
  male: "Male",
  non_binary: "Non-binary",
  prefer_not: "Prefer not to say",
};

/** Whatever may still grow into a day, a month or a year. */
const DATE_PARTS = {
  birthDay: /^(0?[1-9]?|[12]\d|3[01])$/,
  birthMonth: /^(0?[1-9]?|1[0-2])$/,
  birthYear: /^([12]?|(19|20)\d{0,2})$/,
};
export type DatePart = keyof typeof DATE_PARTS;

export const fits = (part: DatePart, text: string) => DATE_PARTS[part].test(text);

/** No further digit would fit, so the next box can have the focus: a month of 5, or of 12. */
export const isFull = (part: DatePart, text: string) =>
  !Array.from("0123456789").some((digit) => fits(part, text + digit));

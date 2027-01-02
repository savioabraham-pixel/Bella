import {
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString,
  type CountryCode,
  type PhoneNumber,
} from "libphonenumber-js/mobile";

export type { CountryCode };

/** Where most people are, so it is chosen in advance and comes first. */
export const HOME: CountryCode = "IN";

const names = new Intl.DisplayNames("en", { type: "region" });

/** Every country, by name first: typing the name jumps to it in the list. */
export const COUNTRIES = getCountries()
  .map((code) => ({ code, name: names.of(code) ?? code }))
  .sort((a, b) => a.name.localeCompare(b.name, "en"))
  .sort((a, b) => Number(b.code === HOME) - Number(a.code === HOME))
  .map(({ code, name }) => ({ code, label: `${name} +${getCountryCallingCode(code)}` }));

/**
 * The mobile number somebody typed, or undefined while it cannot be one. Spaces and the 0 that
 * is dialled inside a country are fine. A number that starts with + says its own country.
 */
export function mobileNumber(
  text: string,
  country: CountryCode,
): PhoneNumber | undefined {
  const number = parsePhoneNumberFromString(text, {
    defaultCountry: country,
    extract: false,
  });
  return number?.isValid() ? number : undefined;
}

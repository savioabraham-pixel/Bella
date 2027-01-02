import examples from "libphonenumber-js/examples.mobile.json";
import { describe, expect, it } from "vitest";

import { COUNTRIES, mobileNumber, type CountryCode } from "@/lib/phone";

describe("the list of countries", () => {
  it("has them all, India first and the rest by name", () => {
    const labels = COUNTRIES.map((country) => country.label);

    expect(labels.length).toBeGreaterThan(200);
    expect(labels.slice(0, 3)).toEqual([
      "India +91",
      "Afghanistan +93",
      "Åland Islands +358",
    ]);
    expect(labels).toContain("Netherlands +31");
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("accepts a mobile number from every one of them", () => {
    const refused = COUNTRIES.filter(({ code }) => !mobileNumber(examples[code], code));

    expect(refused).toEqual([]);
  });
});

describe("a mobile number", () => {
  it.each<[string, CountryCode, string]>([
    ["9000000001", "IN", "+919000000001"],
    ["90000 00001", "IN", "+919000000001"],
    // Germany has two lengths, and people there type the 0.
    ["15112345678", "DE", "+4915112345678"],
    ["0170 1234567", "DE", "+491701234567"],
    // The test number in DEVELOPMENT.md.
    ["650-555-3434", "US", "+16505553434"],
    ["+31 6 12345678", "IN", "+31612345678"],
  ])("reads %s in %s", (text, country, number) => {
    expect(mobileNumber(text, country)?.number).toBe(number);
  });

  it.each<[string, string, CountryCode]>([
    ["nothing", "", "IN"],
    ["only a plus", "+", "IN"],
    ["a digit too few", "900000000", "IN"],
    ["a digit too many", "90000000011", "IN"],
    ["a landline, which gets no message", "1123456789", "IN"],
  ])("refuses %s", (_what, text, country) => {
    expect(mobileNumber(text, country)).toBeUndefined();
  });
});

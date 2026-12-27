import { describe, expect, it } from "vitest";

import { fits, isFull, isName, type DatePart } from "@/lib/signup";

describe("a name", () => {
  it.each([
    "Asha",
    "Mary-Ann",
    "O'Neill",
    "’t Hooft",
    "A. P. J.",
    "José",
    "आशा",
    "শ্রেয়া",
  ])("can be %s", (name) => expect(isName(name)).toBe(true));

  it.each([
    "",
    " ",
    "-",
    "123",
    "Asha1",
    "<b>Asha</b>",
    "Asha\nVerma",
    "Asha 🌸",
    "a@b.c",
  ])("cannot be %j", (name) => expect(isName(name)).toBe(false));
});

describe("a part of the date of birth", () => {
  it.each<[DatePart, string]>([
    ["birthDay", "0"],
    ["birthDay", "09"],
    ["birthDay", "31"],
    ["birthMonth", "12"],
    ["birthYear", "19"],
    ["birthYear", "2008"],
  ])("%s takes %s", (part, text) => expect(fits(part, text)).toBe(true));

  it.each<[DatePart, string]>([
    ["birthDay", "32"],
    ["birthDay", "00"],
    ["birthMonth", "13"],
    ["birthMonth", "24"],
    ["birthYear", "3"],
    ["birthYear", "18"],
    ["birthYear", "19888"],
  ])("%s refuses %s", (part, text) => expect(fits(part, text)).toBe(false));

  it.each<[DatePart, string, boolean]>([
    ["birthDay", "3", false],
    ["birthDay", "4", true],
    ["birthDay", "13", true],
    ["birthMonth", "1", false],
    ["birthMonth", "2", true],
    ["birthMonth", "0", false],
    ["birthYear", "198", false],
    ["birthYear", "1988", true],
  ])("%s with %s is full: %s", (part, text, full) =>
    expect(isFull(part, text)).toBe(full),
  );
});

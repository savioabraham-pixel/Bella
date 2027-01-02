import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { TEST_CODE, testIdentity } from "@/lib/identity";

beforeEach(() => {
  vi.stubGlobal("localStorage", { getItem: () => "local_1234", setItem: vi.fn() });
});
afterEach(() => vi.unstubAllGlobals());

const numberIn = (token: string) => JSON.parse(atob(token.split(".")[1]!)).phone_number;

it("puts the number in the test token only after the right code", async () => {
  const person = testIdentity();
  const confirm = await person.sendCode("+15550100");
  expect(numberIn(await person.token())).toBeUndefined();

  await expect(confirm("654321")).rejects.toThrow(TEST_CODE);
  expect(numberIn(await person.token())).toBeUndefined();

  await confirm(TEST_CODE);
  expect(numberIn(await person.token())).toBe("+15550100");
});

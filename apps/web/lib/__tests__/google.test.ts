import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { googleIdentity } from "@/lib/google";
import { RefusedForNow } from "@/lib/identity";

const sdk = vi.hoisted(() => ({
  GoogleAuthProvider: class {
    setCustomParameters = sdk.setCustomParameters;
  },
  setCustomParameters: vi.fn(),
  signInWithPopup: vi.fn(),
  getAdditionalUserInfo: vi.fn(),
  RecaptchaVerifier: vi.fn(),
  PhoneAuthProvider: class {
    static credential(sent: string, code: string): object {
      return { sent, code };
    }
    verifyPhoneNumber = sdk.verifyPhoneNumber;
  },
  verifyPhoneNumber: vi.fn(),
  updatePhoneNumber: vi.fn(),
  reauthenticateWithCredential: vi.fn(),
  initializeAuth: vi.fn(),
  inMemoryPersistence: {},
  browserPopupRedirectResolver: {},
}));
vi.mock("firebase/app", () => ({ initializeApp: vi.fn() }));
vi.mock("firebase/auth", () => sdk);

const settings = { apiKey: "k", authDomain: "d", projectId: "p" };

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubGlobal("document", { createElement: () => ({}), body: { append: vi.fn() } });
  for (const call of [
    sdk.signInWithPopup,
    sdk.RecaptchaVerifier,
    sdk.verifyPhoneNumber,
    sdk.updatePhoneNumber,
    sdk.reauthenticateWithCredential,
  ]) {
    call.mockReset();
  }
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("asks which account, and takes the name from Google", async () => {
  sdk.signInWithPopup.mockResolvedValue({
    user: { email: "asha@gmail.com", getIdToken: async () => "signed-by-google" },
  });
  sdk.getAdditionalUserInfo.mockReturnValue({
    profile: { given_name: "Asha", family_name: "Verma" },
  });

  const identity = await googleIdentity(settings);

  expect(sdk.setCustomParameters).toHaveBeenCalledWith({ prompt: "select_account" });
  expect(identity).toMatchObject({ firstName: "Asha", lastName: "Verma" });
  expect(await identity?.token()).toBe("signed-by-google");
});

it("does not call a closed window a failure", async () => {
  sdk.signInWithPopup.mockRejectedValue({ code: "auth/popup-closed-by-user" });

  expect(await googleIdentity(settings)).toBeNull();
});

it.each([
  ["auth/popup-blocked", /Allow pop-ups/],
  ["auth/something-new", /did not work/],
])("explains %s", async (code, message) => {
  sdk.signInWithPopup.mockRejectedValue({ code });

  await expect(googleIdentity(settings)).rejects.toThrow(message);
});

describe("the code for the mobile number", () => {
  const PHONE = "+15550100";

  async function person(phoneNumber: string | null = null) {
    const user = { email: "asha@gmail.com", phoneNumber, getIdToken: vi.fn() };
    sdk.signInWithPopup.mockResolvedValue({ user });
    const identity = await googleIdentity(settings);
    if (!identity) throw new Error("nobody signed in");
    return { user, identity };
  }

  it("adds the number to the Google account, and asks for a token that has it", async () => {
    const { user, identity } = await person();
    sdk.verifyPhoneNumber.mockResolvedValue("sent-1");

    const confirm = await identity.sendCode(PHONE);
    await confirm("246810");

    expect(sdk.verifyPhoneNumber).toHaveBeenCalledWith(PHONE, expect.anything());
    const proof = { sent: "sent-1", code: "246810" };
    expect(sdk.updatePhoneNumber).toHaveBeenCalledWith(user, proof);
    expect(user.getIdToken).toHaveBeenCalledWith(true);
  });

  it("checks a number again that the Google account already has", async () => {
    const { user, identity } = await person(PHONE);
    sdk.verifyPhoneNumber.mockResolvedValue("sent-1");

    await (
      await identity.sendCode(PHONE)
    )("246810");

    expect(sdk.reauthenticateWithCredential).toHaveBeenCalledWith(user, {
      sent: "sent-1",
      code: "246810",
    });
    expect(sdk.updatePhoneNumber).not.toHaveBeenCalled();
  });

  it("tries once more by itself, with a new security check, when Google is out of reach", async () => {
    vi.useFakeTimers();
    const { identity } = await person();
    sdk.verifyPhoneNumber
      .mockRejectedValueOnce({ code: "auth/network-request-failed" })
      .mockResolvedValueOnce("sent-2");

    const sending = identity.sendCode(PHONE);
    await vi.runAllTimersAsync();
    await sending;

    const elements = sdk.RecaptchaVerifier.mock.calls.map((call) => call[1]);
    expect(elements).toHaveLength(2);
    expect(elements[0]).not.toBe(elements[1]);
  });

  it.each([
    ["auth/too-many-requests", /few hours/],
    ["auth/quota-exceeded", /tomorrow/],
  ])("does not ask again after %s, and says how long it takes", async (code, message) => {
    const { identity } = await person();
    sdk.verifyPhoneNumber.mockRejectedValue({ code });

    const refusal = await identity.sendCode(PHONE).catch((caught: unknown) => caught);

    expect(refusal).toBeInstanceOf(RefusedForNow);
    expect((refusal as Error).message).toMatch(message);
    expect(sdk.verifyPhoneNumber).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["auth/invalid-verification-code", /code is not right/],
    ["auth/code-expired", /too old/],
    ["auth/credential-already-in-use", /another Bella account/],
    ["auth/account-exists-with-different-credential", /another Bella account/],
    ["auth/something-new", /could not be checked/],
  ])("explains %s", async (code, message) => {
    const { identity } = await person();
    sdk.verifyPhoneNumber.mockResolvedValue("sent-1");
    sdk.updatePhoneNumber.mockRejectedValue({ code });

    const confirm = await identity.sendCode(PHONE);

    await expect(confirm("000000")).rejects.toThrow(message);
  });
});

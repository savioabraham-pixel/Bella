import { beforeEach, expect, it, vi } from "vitest";

import { googleIdentity } from "@/lib/google";

const sdk = vi.hoisted(() => ({
  GoogleAuthProvider: class {
    setCustomParameters = sdk.setCustomParameters;
  },
  setCustomParameters: vi.fn(),
  signInWithPopup: vi.fn(),
  getAdditionalUserInfo: vi.fn(),
  initializeAuth: vi.fn(),
  inMemoryPersistence: {},
  browserPopupRedirectResolver: {},
}));
vi.mock("firebase/app", () => ({ initializeApp: vi.fn() }));
vi.mock("firebase/auth", () => sdk);

const settings = { apiKey: "k", authDomain: "d", projectId: "p" };

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  sdk.signInWithPopup.mockReset();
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

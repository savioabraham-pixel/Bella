import type { User } from "firebase/auth";

import { RefusedForNow, type Identity } from "@/lib/identity";

/** Which Firebase project signs people in. Public: every visitor's browser is given these. */
export interface FirebaseSettings {
  apiKey: string;
  authDomain: string;
  projectId: string;
}

async function load(settings: FirebaseSettings) {
  const [{ initializeApp }, sdk] = await Promise.all([
    import("firebase/app"),
    import("firebase/auth"),
  ]);
  const auth = sdk.initializeAuth(initializeApp(settings), {
    // Bella has a session of her own. A second one, kept by Firebase, would outlive a
    // sign-out on a shared computer.
    persistence: sdk.inMemoryPersistence,
    popupRedirectResolver: sdk.browserPopupRedirectResolver,
  });
  return { sdk, auth };
}

type Firebase = Awaited<ReturnType<typeof load>>;
let loading: ReturnType<typeof load> | null = null;

/**
 * Fetches what the button needs, before it is pressed. A browser blocks Google's window
 * when it opens too long after the click.
 */
export function prepareGoogle(settings: FirebaseSettings): ReturnType<typeof load> {
  if (!loading) {
    loading = load(settings);
    // Offline just now, perhaps. The next attempt starts over.
    loading.catch(() => (loading = null));
  }
  return loading;
}

const CLOSED = ["auth/popup-closed-by-user", "auth/user-cancelled"];
const PROBLEMS: Record<string, string> = {
  "auth/popup-blocked":
    "Your browser blocked Google's window. Allow pop-ups for this page, then try again.",
  "auth/network-request-failed":
    "Google could not be reached. Check your connection, then try again.",
  "auth/unauthorized-domain":
    "Google sign-in is not switched on for this web address yet. Please tell the person who runs Bella.",
};

const codeOf = (caught: unknown) => (caught as { code?: string })?.code ?? "";

const TAKEN = "This mobile number already belongs to another Bella account.";
const PHONE_PROBLEMS: Record<string, string> = {
  "auth/invalid-phone-number": "That mobile number does not look right. Please check it.",
  "auth/too-many-requests":
    "Google has had too many requests for this number and refuses more for now. Try again in a few hours, or use another number.",
  "auth/quota-exceeded":
    "Bella has sent as many messages as she may today. Please try again tomorrow.",
  "auth/operation-not-allowed":
    "Bella cannot send messages to this country yet. Please tell the person who runs Bella.",
  "auth/captcha-check-failed":
    "Google's security check refused this web address. Please tell the person who runs Bella.",
  "auth/network-request-failed":
    "Google could not be reached. Check your connection, then ask for a new code.",
  "auth/invalid-verification-code":
    "That code is not right. Check the message, then try again.",
  "auth/code-expired": "That code is too old. Please ask for a new one.",
  "auth/credential-already-in-use": TAKEN,
  "auth/account-exists-with-different-credential": TAKEN,
};

const FOR_NOW = ["auth/too-many-requests", "auth/quota-exceeded"];

function phoneProblem(what: string, caught: unknown, otherwise: string): Error {
  const code = codeOf(caught);
  console.error(what, code || caught);
  const words = PHONE_PROBLEMS[code] ?? otherwise;
  return FOR_NOW.includes(code) ? new RefusedForNow(words) : new Error(words);
}

/**
 * Worth a second try: Google's security check is only fetched when a code is asked for, and
 * on mobile data that often fails once. Its own failures carry no code. Everything else would
 * fail again, or make "too many attempts" worse.
 */
const PASSING = [
  "",
  "auth/network-request-failed",
  "auth/internal-error",
  "auth/captcha-check-failed",
  "auth/invalid-app-credential",
  "auth/timeout",
];
const SECOND_TRY_MS = 800;

async function textCode({ sdk, auth }: Firebase, phone: string): Promise<string> {
  // New for every attempt: a check is spent by using it, even when that fails, and Google
  // refuses to put a second one in the same element.
  const host = document.createElement("div");
  document.body.append(host);
  const check = new sdk.RecaptchaVerifier(auth, host, { size: "invisible" });
  try {
    return await new sdk.PhoneAuthProvider(auth).verifyPhoneNumber(phone, check);
  } finally {
    // Hidden and not removed, because Google's script still looks for it afterwards.
    host.hidden = true;
  }
}

async function sendCode(firebase: Firebase, user: User, phone: string) {
  const { sdk } = firebase;
  let sent: string;
  try {
    sent = await textCode(firebase, phone).catch(async (caught) => {
      if (!PASSING.includes(codeOf(caught))) throw caught;
      await new Promise((resolve) => setTimeout(resolve, SECOND_TRY_MS));
      return textCode(firebase, phone);
    });
  } catch (caught) {
    throw phoneProblem(
      "Sending the code failed",
      caught,
      "The code could not be sent. Please ask for a new one.",
    );
  }

  return async (code: string) => {
    try {
      const proof = sdk.PhoneAuthProvider.credential(sent, code);
      // Adds the number to the Google account. Signing in with it instead would start a
      // second Firebase user, whose token has no email address.
      if (user.phoneNumber === phone) await sdk.reauthenticateWithCredential(user, proof);
      else await sdk.updatePhoneNumber(user, proof);
      // The token from before does not have the number in it.
      await user.getIdToken(true);
    } catch (caught) {
      throw phoneProblem(
        "Checking the code failed",
        caught,
        "The code could not be checked. Please try again.",
      );
    }
  };
}

/** Google's own window. Null when it was closed without choosing an account. */
export async function googleIdentity(
  settings: FirebaseSettings,
): Promise<Identity | null> {
  try {
    const firebase = await prepareGoogle(settings);
    const { sdk, auth } = firebase;
    const provider = new sdk.GoogleAuthProvider();
    // Always ask which account. Otherwise a shared computer opens the Bella of whoever
    // used Google last.
    provider.setCustomParameters({ prompt: "select_account" });

    const result = await sdk.signInWithPopup(auth, provider);
    const profile = sdk.getAdditionalUserInfo(result)?.profile;
    return {
      label: `Google account: ${result.user.email}`,
      firstName: String(profile?.given_name ?? ""),
      lastName: String(profile?.family_name ?? ""),
      sendCode: (phone) => sendCode(firebase, result.user, phone),
      token: () => result.user.getIdToken(),
    };
  } catch (caught) {
    const code = codeOf(caught);
    if (CLOSED.includes(code)) return null;
    console.error("Google sign-in failed", code || caught);
    throw new Error(PROBLEMS[code] ?? "Google sign-in did not work. Please try again.");
  }
}

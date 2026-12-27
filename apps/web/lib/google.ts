import type { Identity } from "@/lib/identity";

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

/** Google's own window. Null when it was closed without choosing an account. */
export async function googleIdentity(
  settings: FirebaseSettings,
): Promise<Identity | null> {
  try {
    const { sdk, auth } = await prepareGoogle(settings);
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
      token: () => result.user.getIdToken(),
    };
  } catch (caught) {
    const code = (caught as { code?: string }).code ?? "";
    if (CLOSED.includes(code)) return null;
    console.error("Google sign-in failed", code || caught);
    throw new Error(PROBLEMS[code] ?? "Google sign-in did not work. Please try again.");
  }
}

import { ChatShell } from "@/components/chat-shell";
import type { FirebaseSettings } from "@/lib/google";

/**
 * Null means the test sign-in. Read for each request and not at build time, so that one
 * image serves every installation.
 */
function firebaseSettings(): FirebaseSettings | null {
  if (process.env.AUTH_PROVIDER !== "firebase") return null;
  const { FIREBASE_API_KEY: apiKey, FIREBASE_PROJECT_ID: projectId } = process.env;
  if (!apiKey || !projectId) {
    throw new Error(
      "AUTH_PROVIDER=firebase needs FIREBASE_PROJECT_ID and FIREBASE_API_KEY",
    );
  }
  return { apiKey, projectId, authDomain: `${projectId}.firebaseapp.com` };
}

/**
 * The chat surface.
 *
 * Client-rendered, because the interesting part is a stream: the reply arrives token by
 * token over SSE and there is nothing useful to render on the server first.
 */
export default function HomePage() {
  return <ChatShell firebase={firebaseSettings()} />;
}

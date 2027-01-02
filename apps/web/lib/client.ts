/**
 * Browser API client.
 *
 * Talks to the API directly from the browser rather than proxying through Next.js: the
 * reply is a stream, and putting a server hop in the middle means buffering it.
 *
 * Streaming uses `fetch` with a `ReadableStream` rather than `EventSource`. `EventSource`
 * cannot set an `Authorization` header — it only carries cookies — and the access token is
 * deliberately not a cookie. The cost is parsing SSE frames by hand, which is thirty lines;
 * the alternative is putting a bearer token in a query string, where it lands in logs.
 */

import type { ExportedData } from "@/lib/export";
import type { Language } from "@/lib/language";
import { LEGAL_VERSION } from "@/lib/legal";

/**
 * Where the API lives.
 *
 * Same-origin, always. `next.config.ts` rewrites `/api/v1/*` to the API container, which
 * settles four things at once that a direct cross-origin call gets wrong:
 *
 *   - no CORS preflight, and no origin allowlist to keep in step with the URL bar;
 *   - the page's own CSP is `connect-src 'self'`, which a cross-origin call violates;
 *   - `localhost` resolves to both ::1 and 127.0.0.1, and a hard-coded spelling breaks
 *     whichever one the user did not type;
 *   - the refresh cookie stays first-party.
 *
 * A deployment that serves the API on its own hostname sets NEXT_PUBLIC_API_URL and adds
 * that origin to the CSP.
 */
const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "";
const V1 = API_BASE ? `${API_BASE}/v1` : "/api/v1";

export interface AuthenticatedUser {
  id: string;
  display_id: string;
  preferred_name: string | null;
  role: string;
  locale: string;
  timezone: string;
  onboarding_complete: boolean;
}

export interface SessionResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  user: AuthenticatedUser;
}

export interface Thread {
  id: string;
  title: string;
  title_generated: boolean;
  pinned: boolean;
  archived: boolean;
  message_count: number;
  last_message_at: string | null;
  created_at: string;
}

export type MessageStatus = "pending" | "streaming" | "complete" | "failed" | "cancelled";

export interface Message {
  id: string;
  thread_id: string;
  seq: number;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  status: MessageStatus;
  model: string | null;
  finish_reason: string | null;
  created_at: string;
}

export interface SearchHit {
  thread_id: string;
  thread_title: string;
  message_id: string | null;
  seq: number | null;
  role: string | null;
  /** Contains <b> tags around the matched terms, from Postgres ts_headline. */
  snippet: string;
  created_at: string;
}

export interface Memory {
  id: string;
  content: string;
  /** "high" is about health, grief, money and the like. */
  sensitivity: "normal" | "high";
  created_at: string;
}

export interface MemoryList {
  items: Memory[];
  limit: number;
  paused: boolean;
}

export interface Profile {
  display_id: string;
  email: string | null;
  phone_e164: string | null;
  created_at: string;
  full_name: string | null;
  preferred_name: string | null;
  gender: string | null;
  date_of_birth: string | null;
}

export interface Consent {
  kind: string;
  version: string;
  granted: boolean;
  granted_at: string;
}

export interface Spot {
  latitude: number;
  longitude: number;
}

export interface PlaceName {
  name: string;
  /** What tells it apart from others of that name: "England, United Kingdom". */
  region: string;
}

export type Place = Spot & PlaceName;

/** In degrees Celsius and km/h. Times are the clock of the place, without a zone. */
export interface Weather {
  time: string;
  temperature: number;
  feels_like: number | null;
  humidity: number | null;
  wind_speed: number | null;
  /** See `skyOf`. */
  code: number | null;
  is_day: boolean;
  days: {
    date: string;
    high: number | null;
    low: number | null;
    code: number | null;
    rain_chance: number | null;
    sunrise: string | null;
    sunset: string | null;
    hours: {
      time: string;
      temperature: number | null;
      code: number | null;
      is_day: boolean;
      rain_chance: number | null;
    }[];
  }[];
}

/** Micrograms of particles in a cubic metre, on average over the last 24 hours. */
export interface Air {
  pm2_5: number;
  pm10: number;
}

export interface Accepted {
  message_id: string;
  assistant_message_id: string;
  seq: number;
  stream_url: string;
  idempotent_replay: boolean;
}

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export interface StoredSession {
  token: string;
  user: AuthenticatedUser;
}

export const SESSION_KEY = "bella.session";

export function readSession(): StoredSession | null {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) ?? "null") as StoredSession;
  } catch {
    localStorage.removeItem(SESSION_KEY);
    return null;
  }
}

function ownerOf(token: string): string {
  const payload = (token.split(".")[1] ?? "").replace(/-/g, "+").replace(/_/g, "/");
  return (JSON.parse(atob(payload)) as { sub: string }).sub;
}

/**
 * The stored token, which this tab or another may have renewed since `token` was read.
 *
 * Null when nobody is signed in any more, or somebody else is: a page left open from one
 * person's session must never act as the next.
 */
function currentToken(token: string): string | null {
  const session = readSession();
  return session && session.user.id === ownerOf(token) ? session.token : null;
}

/**
 * Trade the refresh cookie for a new access token. Null means the session is over.
 *
 * One at a time across all tabs. A refresh token works once, and the server reads a second
 * use as theft and ends the session.
 */
async function renew(expired: string): Promise<string | null> {
  return await navigator.locks.request("bella.refresh", async () => {
    const token = currentToken(expired);
    if (token !== expired) return token;

    const next = await request<SessionResponse>("/auth/refresh", null, {
      method: "POST",
    });
    const session = readSession();
    // Signed out, or replaced by someone else, while the request was on its way.
    if (!session || currentToken(expired) === null) return null;
    if (next.user.id !== session.user.id) return null;

    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ ...session, token: next.access_token }),
    );
    return next.access_token;
  });
}

/** `fetch` as the signed-in person, renewing an expired access token once. */
async function authorizedFetch(
  path: string,
  token: string | null,
  init: RequestInit,
): Promise<Response> {
  const attempt = (bearer: string | null) =>
    fetch(`${V1}${path}`, {
      ...init,
      headers: {
        ...init.headers,
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      },
      // The refresh cookie is path-scoped to the auth routes and must ride along there.
      credentials: "include",
    });

  if (!token) return attempt(null);

  const current = currentToken(token) ?? token;
  const response = await attempt(current);
  if (response.status !== 401) return response;

  const renewed = await renew(current);
  return renewed ? attempt(renewed) : response;
}

/** The API's error envelope, which every failure uses. */
interface ErrorEnvelope {
  error?: { code?: string; message?: string };
}

async function request<T>(
  path: string,
  token: string | null,
  init: RequestInit = {},
): Promise<T> {
  const response = await authorizedFetch(path, token, {
    ...init,
    headers: { "Content-Type": "application/json", ...init.headers },
  }).catch((caught: unknown) => {
    // What `fetch` throws without a connection reads "Failed to fetch", or worse.
    if (!(caught instanceof TypeError)) throw caught;
    throw new Error("Bella cannot be reached. Check your connection and try again.");
  });

  if (!response.ok) {
    let code = `http_${response.status}`;
    let message = `Request failed (${response.status})`;
    try {
      const body = (await response.json()) as ErrorEnvelope;
      code = body.error?.code ?? code;
      message = body.error?.message ?? message;
    } catch {
      // A non-JSON failure — the status is all we have.
    }
    throw new ApiError(code, message, response.status);
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/**
 * Every page of a list, in order.
 *
 * shortcut: a long chat is read whole each time, 100 rows a request; load the newest page
 * first and older ones on scroll when chats pass a few thousand messages.
 */
async function requestAll<T>(path: string, token: string): Promise<{ items: T[] }> {
  const items: T[] = [];
  let cursor: string | null = null;
  do {
    const query: string = cursor ? `&cursor=${encodeURIComponent(cursor)}` : "";
    const page: { items: T[]; next_cursor: string | null } = await request(
      `${path}?limit=100${query}`,
      token,
    );
    items.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor);
  return { items };
}

const LEGAL_KINDS = ["privacy", "terms"];

/** The latest message sent, until the server has accepted it. */
let unanswered: { key: string; id: string } | null = null;

export const api = {
  /**
   * The session of somebody who has signed up before. Null means they still have to.
   *
   * shortcut: whoever has not agreed to the newest legal text fills in the whole form
   * again; ask only for the tick once there are people to ask.
   */
  async signInAgain(idToken: string): Promise<SessionResponse | null> {
    try {
      const session = await request<SessionResponse>("/auth/session", null, {
        method: "POST",
        body: JSON.stringify({
          id_token: idToken,
          device_name: "Browser",
          create: false,
        }),
      });
      if (!session.user.onboarding_complete) return null;

      const items = await api.listConsents(session.access_token);
      const agreed = LEGAL_KINDS.every((kind) =>
        items.some((c) => c.kind === kind && c.granted && c.version === LEGAL_VERSION),
      );
      return agreed ? session : null;
    } catch (caught) {
      // No account yet, or one from before mobile numbers were checked.
      const unfinished = ["account_not_found", "phone_required"];
      if (caught instanceof ApiError && unfinished.includes(caught.code)) return null;
      throw caught;
    }
  },

  signIn(idToken: string): Promise<SessionResponse> {
    return request<SessionResponse>("/auth/session", null, {
      method: "POST",
      body: JSON.stringify({ id_token: idToken, device_name: "Browser" }),
    });
  },

  /** End the session on the server too, so that its refresh cookie stops working. */
  async logout(token: string): Promise<void> {
    const end = (bearer: string) => request("/auth/logout", bearer, { method: "POST" });
    try {
      await end(token);
    } catch (caught) {
      if (!(caught instanceof ApiError && caught.status === 401)) throw caught;
      // The access token had expired, but the session behind it is still open.
      const session = await request<SessionResponse>("/auth/refresh", null, {
        method: "POST",
      });
      await end(session.access_token);
    }
  },

  /** One tick at sign-up agrees to both documents. The API keeps a record of each. */
  async acceptLegal(token: string): Promise<void> {
    for (const kind of LEGAL_KINDS) {
      await request("/me/consents", token, {
        method: "POST",
        body: JSON.stringify({ kind, version: LEGAL_VERSION, granted: true }),
      });
    }
  },

  readProfile(token: string): Promise<Profile> {
    return request("/me", token);
  },

  updateProfile(token: string, patch: Record<string, string | null>): Promise<Profile> {
    return request("/me", token, { method: "PATCH", body: JSON.stringify(patch) });
  },

  /** The newest answer to each kind of consent. */
  async listConsents(token: string): Promise<Consent[]> {
    return (await request<{ items: Consent[] }>("/me/consents", token)).items;
  },

  /** Null means the language the person writes in. */
  async readLanguage(token: string): Promise<Language | null> {
    type Preferences = { reply_language: Language | null };
    return (await request<Preferences>("/me/preferences", token)).reply_language;
  },

  pickLanguage(token: string, language: Language | null): Promise<void> {
    return request("/me/preferences", token, {
      method: "PATCH",
      body: JSON.stringify({ reply_language: language }),
    });
  },

  sendFeedback(
    token: string,
    kind: string,
    content: string,
  ): Promise<{ reference: string }> {
    return request("/feedback", token, {
      method: "POST",
      body: JSON.stringify({ kind, content }),
    });
  },

  exportData(token: string): Promise<ExportedData> {
    return request("/me/export", token);
  },

  deleteAccount(token: string): Promise<void> {
    return request("/me", token, { method: "DELETE" });
  },

  listMemories(token: string): Promise<MemoryList> {
    return request("/memories", token);
  },

  updateMemory(token: string, id: string, content: string): Promise<Memory> {
    return request(`/memories/${id}`, token, {
      method: "PATCH",
      body: JSON.stringify({ content }),
    });
  },

  forgetMemory(token: string, id: string): Promise<void> {
    return request(`/memories/${id}`, token, { method: "DELETE" });
  },

  /** A consent, so that there is a record of when it was given and taken back. */
  setRemembering(token: string, on: boolean): Promise<void> {
    return request("/me/consents", token, {
      method: "POST",
      body: JSON.stringify({
        kind: "memory_storage",
        version: LEGAL_VERSION,
        granted: on,
      }),
    });
  },

  weather(token: string, { latitude, longitude }: Spot): Promise<Weather> {
    return request("/tools/weather", token, {
      method: "POST",
      body: JSON.stringify({ latitude, longitude }),
    });
  },

  air(token: string, { latitude, longitude }: Spot): Promise<Air> {
    return request("/tools/air", token, {
      method: "POST",
      body: JSON.stringify({ latitude, longitude }),
    });
  },

  namePlace(token: string, { latitude, longitude }: Spot): Promise<PlaceName> {
    return request("/tools/geocode", token, {
      method: "POST",
      body: JSON.stringify({ latitude, longitude }),
    });
  },

  findPlaces(token: string, query: string): Promise<{ items: Place[] }> {
    return request("/tools/places", token, {
      method: "POST",
      body: JSON.stringify({ query }),
    });
  },

  listThreads(token: string): Promise<{ items: Thread[] }> {
    return requestAll("/threads", token);
  },

  createThread(token: string): Promise<Thread> {
    return request("/threads", token, { method: "POST", body: "{}" });
  },

  renameThread(token: string, threadId: string, title: string): Promise<Thread> {
    return request(`/threads/${threadId}`, token, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    });
  },

  summarise(token: string, threadId: string): Promise<{ summary: string | null }> {
    return request(`/threads/${threadId}/summarise`, token, { method: "POST" });
  },

  search(token: string, query: string): Promise<{ items: SearchHit[] }> {
    return request(`/search?q=${encodeURIComponent(query)}&limit=25`, token);
  },

  deleteThread(token: string, threadId: string): Promise<void> {
    return request(`/threads/${threadId}`, token, { method: "DELETE" });
  },

  listMessages(token: string, threadId: string): Promise<{ items: Message[] }> {
    return requestAll(`/threads/${threadId}/messages`, token);
  },

  async send(token: string, threadId: string, content: string): Promise<Accepted> {
    // The same words to the same chat, with no answer to the first attempt, are a retry.
    // They carry the same id, so if the first one did arrive the server returns that turn
    // rather than billing for two.
    const key = `${threadId} ${content}`;
    if (unanswered?.key !== key) unanswered = { key, id: crypto.randomUUID() };
    const accepted = await request<Accepted>(`/threads/${threadId}/messages`, token, {
      method: "POST",
      body: JSON.stringify({ content, client_message_id: unanswered.id }),
    });
    unanswered = null;
    return accepted;
  },

  cancel(token: string, threadId: string, messageId: string): Promise<Message> {
    return request(`/threads/${threadId}/messages/${messageId}/cancel`, token, {
      method: "POST",
    });
  },

  regenerate(token: string, threadId: string, messageId: string): Promise<Accepted> {
    return request(`/threads/${threadId}/messages/${messageId}/regenerate`, token, {
      method: "POST",
    });
  },
};

export interface StreamHandlers {
  onDelta(text: string): void;
  onDone(): void;
  onError(message: string): void;
}

const RECONNECT_ATTEMPTS = 5;
const RECONNECT_DELAY_MS = 1000;

/**
 * Consume an SSE reply.
 *
 * Returns an abort function. Aborting only drops *this reader* — the server keeps
 * generating, which is deliberate: closing a laptop lid should not discard the answer.
 * Stopping generation is a separate, explicit call to `api.cancel`.
 *
 * A dropped connection is picked up where it broke off. `EventSource` would do that by
 * itself; with `fetch` it is this function's job.
 */
export function streamReply(
  token: string,
  streamUrl: string,
  handlers: StreamHandlers,
): () => void {
  const controller = new AbortController();
  // The server returns `/v1/threads/…/stream`; the client adds whichever prefix it uses.
  const path = streamUrl.replace(/^\/v1/, "");
  let lastEventId = "";

  /** Read one connection. True once the reply has ended, false if it broke off early. */
  async function read(): Promise<boolean> {
    const response = await authorizedFetch(path, token, {
      headers: {
        Accept: "text/event-stream",
        ...(lastEventId ? { "Last-Event-ID": lastEventId } : {}),
      },
      signal: controller.signal,
    });

    if (!response.ok || !response.body) {
      const message = `Stream failed (${response.status})`;
      throw new ApiError("stream_failed", message, response.status);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    for (;;) {
      const { done, value } = await reader.read();
      if (done) return false;

      buffer += decoder.decode(value, { stream: true });

      // Frames are separated by a blank line. Anything after the last separator is a
      // partial frame and stays in the buffer until the rest of it arrives.
      const frames = buffer.split("\n\n");
      buffer = frames.pop() ?? "";

      for (const frame of frames) {
        if (!frame.trim() || frame.startsWith(":")) continue; // heartbeat

        let event = "message";
        let data = "{}";
        for (const line of frame.split("\n")) {
          if (line.startsWith("id: ")) lastEventId = line.slice(4);
          else if (line.startsWith("event: ")) event = line.slice(7);
          else if (line.startsWith("data: ")) data = line.slice(6);
        }

        const payload = JSON.parse(data) as { text?: string; message?: string };
        if (event === "delta" && payload.text) handlers.onDelta(payload.text);
        else if (event === "done") {
          handlers.onDone();
          return true;
        } else if (event === "error") {
          handlers.onError(payload.message ?? "Something went wrong.");
          return true;
        }
      }
    }
  }

  void (async () => {
    for (let attempt = 1; !controller.signal.aborted; attempt++) {
      try {
        if (await read()) return;
      } catch (error) {
        if (controller.signal.aborted) return;
        // A refusal, not a dropped connection: asking again would get the same answer.
        if (error instanceof ApiError && error.status < 500) {
          return handlers.onError(error.message);
        }
      }
      if (attempt > RECONNECT_ATTEMPTS) {
        return handlers.onError("Connection lost. Open the chat again to see the reply.");
      }
      await new Promise((resolve) => setTimeout(resolve, RECONNECT_DELAY_MS));
    }
  })();

  return () => controller.abort();
}

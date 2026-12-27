"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  ApiError,
  SESSION_KEY,
  api,
  readSession,
  streamReply,
  type Message,
  type StoredSession,
  type Thread,
} from "@/lib/client";
import { DEV_UID_KEY, Gate, type Registration } from "@/components/gate";
import { Composer } from "@/components/composer";
import { MessageList } from "@/components/message-list";
import { Sidebar } from "@/components/sidebar";
import { Splash } from "@/components/splash";
import { Topbar } from "@/components/topbar";
import { SearchOverlay } from "@/components/search-overlay";

const THEME_KEY = "bella.dark";
const SPLASH_KEY = "bella.splash-seen";

/**
 * The chat surface, thrown away and built anew each time someone signs out.
 *
 * Everything on screen is somebody's private conversation. Starting over leaves no list to
 * forget to clear, and no late response that could put one back in front of the next person.
 */
export function ChatShell() {
  const [visit, setVisit] = useState(0);
  const startOver = useCallback(() => setVisit((current) => current + 1), []);
  return <Shell key={visit} onSignedOut={startOver} />;
}

/**
 * State lives here rather than in a store: there is one screen, and the only genuinely
 * moving part is a single in-flight reply. `streaming` holds the id of the assistant row
 * being written, which is what tells the composer to offer Stop instead of Send.
 */
function Shell({ onSignedOut }: { onSignedOut: () => void }) {
  const [session, setSession] = useState<StoredSession | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [threads, setThreads] = useState<Thread[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [streaming, setStreaming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [splash, setSplash] = useState(true);
  const [dark, setDark] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searching, setSearching] = useState(false);

  // Aborts the reader, not the generation. Stopping is a separate, explicit API call —
  // closing a laptop lid should not discard an answer that is already being paid for.
  const abortRef = useRef<(() => void) | null>(null);
  useEffect(() => () => abortRef.current?.(), []);

  // Goes up whenever the transcript on screen is replaced or added to. A response that was
  // asked for before the latest change belongs to something no longer shown.
  const viewRef = useRef(0);

  /** Leave whatever is on screen. A reply being written carries on, on the server. */
  const leaveThread = useCallback(() => {
    abortRef.current?.();
    abortRef.current = null;
    setStreaming(null);
    setError(null);
    viewRef.current++;
  }, []);

  // ── session ────────────────────────────────────────────────────────────────
  useEffect(() => {
    setSession(readSession());
    // Dark mode is a class on <body>, which is what the ported stylesheet keys off.
    const storedDark = localStorage.getItem(THEME_KEY) === "1";
    setDark(storedDark);
    document.body.classList.toggle("dark", storedDark);

    // The splash is shown once per session, not on every navigation.
    setSplash(sessionStorage.getItem(SPLASH_KEY) !== "1");
    setRestoring(false);
  }, []);

  const toggleTheme = useCallback(() => {
    setDark((current) => {
      const next = !current;
      localStorage.setItem(THEME_KEY, next ? "1" : "0");
      document.body.classList.toggle("dark", next);
      return next;
    });
  }, []);

  const dismissSplash = useCallback(() => {
    sessionStorage.setItem(SPLASH_KEY, "1");
    setSplash(false);
  }, []);

  const forgetSession = useCallback(() => {
    localStorage.removeItem(SESSION_KEY);
    onSignedOut();
  }, [onSignedOut]);

  const signOut = useCallback(() => {
    // Best effort: with no connection, this browser still has to let go of the chat.
    if (session) void api.logout(session.token).catch(() => undefined);
    forgetSession();
  }, [session, forgetSession]);

  /** Somebody else is at the keyboard, so they must not be given the same account. */
  const notYou = useCallback(() => {
    localStorage.removeItem(DEV_UID_KEY);
    signOut();
  }, [signOut]);

  const register = useCallback(async (registration: Registration) => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const response = await api.signIn(
        registration.uid,
        registration.preferredName,
        registration.phone,
      );
      const next = { token: response.access_token, user: response.user };

      // Before anything about the person is stored, and nobody gets in without it.
      await api.acceptLegal(next.token);

      // The gate collected more than a token can carry. Persisting it here means the
      // first greeting already uses the right name.
      const profile = await api.updateProfile(next.token, {
        full_name: `${registration.firstName} ${registration.lastName}`,
        preferred_name: registration.preferredName,
        gender: registration.gender,
        date_of_birth: registration.dateOfBirth,
      });
      next.user = { ...next.user, preferred_name: profile.preferred_name };

      localStorage.setItem(SESSION_KEY, JSON.stringify(next));
      setSession(next);
    } catch (caught) {
      setAuthError(caught instanceof Error ? caught.message : "Could not sign in.");
    } finally {
      setSigningIn(false);
    }
  }, []);

  // Bella tells the time by the zone in the profile. Sent on every visit, because another
  // device may have set it to somewhere else since the last one.
  useEffect(() => {
    if (!session) return;
    const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
    api.updateProfile(session.token, { timezone: timeZone }).catch(() => undefined);
  }, [session]);

  /** The client has already tried to renew the session, so a 401 means sign in again. */
  const handle = useCallback(
    (caught: unknown) => {
      if (caught instanceof ApiError && caught.status === 401) {
        forgetSession();
        return;
      }
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    },
    [forgetSession],
  );

  // ── threads ────────────────────────────────────────────────────────────────
  const refreshThreads = useCallback(async () => {
    if (!session) return;
    try {
      setThreads((await api.listThreads(session.token)).items);
    } catch (caught) {
      handle(caught);
    }
  }, [session, handle]);

  useEffect(() => {
    void refreshThreads();
  }, [refreshThreads]);

  /** Show the stored messages, and return them unless the reader has moved on. */
  const reloadMessages = useCallback(
    async (id: string): Promise<Message[] | null> => {
      if (!session) return null;
      const view = viewRef.current;
      try {
        const { items } = await api.listMessages(session.token, id);
        if (viewRef.current !== view) return null;
        setMessages(items);
        return items;
      } catch (caught) {
        handle(caught);
        return null;
      }
    },
    [session, handle],
  );

  const newThread = useCallback(async () => {
    if (!session) return;
    const view = viewRef.current;
    try {
      const thread = await api.createThread(session.token);
      setThreads((current) => [thread, ...current]);
      if (viewRef.current !== view) return;
      leaveThread();
      setThreadId(thread.id);
      setMessages([]);
    } catch (caught) {
      handle(caught);
    }
  }, [session, handle, leaveThread]);

  const removeThread = useCallback(
    async (id: string) => {
      if (!session) return;
      try {
        await api.deleteThread(session.token, id);
        setThreads((current) => current.filter((thread) => thread.id !== id));
        if (threadId === id) {
          leaveThread();
          setThreadId(null);
          setMessages([]);
        }
      } catch (caught) {
        handle(caught);
      }
    },
    [session, threadId, handle, leaveThread],
  );

  // ── streaming ──────────────────────────────────────────────────────────────
  const consume = useCallback(
    (token: string, assistantId: string, streamUrl: string, activeThreadId: string) => {
      viewRef.current++;
      setStreaming(assistantId);

      abortRef.current = streamReply(token, streamUrl, {
        onDelta: (text) =>
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantId
                ? { ...message, content: message.content + text, status: "streaming" }
                : message,
            ),
          ),
        onDone: () => {
          setStreaming(null);
          abortRef.current = null;
          setMessages((current) =>
            current.map((row) =>
              row.id === assistantId ? { ...row, status: "complete" } : row,
            ),
          );
          // The stored rows are authoritative: they carry the final status and the model,
          // and the server may have named the thread while the reply was being written.
          void reloadMessages(activeThreadId);
          void refreshThreads();
        },
        onError: (message) => {
          setStreaming(null);
          abortRef.current = null;
          setError(message);
          setMessages((current) =>
            current.map((row) =>
              row.id === assistantId ? { ...row, status: "failed" } : row,
            ),
          );
        },
      });
    },
    [reloadMessages, refreshThreads],
  );

  const openThread = useCallback(
    async (id: string) => {
      if (!session) return;
      leaveThread();
      setThreadId(id);
      const last = (await reloadMessages(id))?.at(-1);
      // Left while Bella was still answering, or before she had started.
      if (last && (last.status === "pending" || last.status === "streaming")) {
        consume(
          session.token,
          last.id,
          `/v1/threads/${id}/stream?message_id=${last.id}`,
          id,
        );
      }
    },
    [session, reloadMessages, consume, leaveThread],
  );

  const send = useCallback(
    async (content: string): Promise<boolean> => {
      if (!session) return false;
      setError(null);
      const view = ++viewRef.current;

      try {
        let active = threadId;
        if (!active) {
          const thread = await api.createThread(session.token);
          setThreads((current) => [thread, ...current]);
          if (viewRef.current === view) setThreadId(thread.id);
          active = thread.id;
        }

        const accepted = await api.send(session.token, active, content);
        // Another chat is open by now. This one shows the turn when it is next opened.
        if (viewRef.current !== view) return true;
        // An earlier attempt did arrive, so the turn may be on screen and answered already.
        if (accepted.idempotent_replay) {
          await openThread(active);
          return true;
        }
        const now = new Date().toISOString();

        // Both rows already exist on the server. This mirrors them locally so the screen
        // updates without waiting for a round trip.
        setMessages((current) => [
          ...current,
          {
            id: accepted.message_id,
            thread_id: active,
            seq: accepted.seq,
            role: "user",
            content,
            status: "complete",
            model: null,
            finish_reason: null,
            created_at: now,
          },
          {
            id: accepted.assistant_message_id,
            thread_id: active,
            seq: accepted.seq + 1,
            role: "assistant",
            content: "",
            status: "pending",
            model: null,
            finish_reason: null,
            created_at: now,
          },
        ]);

        consume(
          session.token,
          accepted.assistant_message_id,
          accepted.stream_url,
          active,
        );
        return true;
      } catch (caught) {
        handle(caught);
        return false;
      }
    },
    [session, threadId, consume, openThread, handle],
  );

  const stop = useCallback(async () => {
    if (!session || !threadId || !streaming) return;
    abortRef.current?.();
    abortRef.current = null;
    setStreaming(null);
    // Not reloaded: the words so far are on screen now, and reach the database only once
    // the writer has noticed that it should stop.
    setMessages((current) =>
      current.map((row) =>
        row.id === streaming ? { ...row, status: "cancelled" } : row,
      ),
    );
    try {
      await api.cancel(session.token, threadId, streaming);
    } catch (caught) {
      handle(caught);
    }
  }, [session, threadId, streaming, handle]);

  // The button stays on screen until the server has answered, so it can be clicked twice.
  const retryingRef = useRef(false);
  const regenerate = useCallback(
    async (messageId: string) => {
      if (!session || !threadId || retryingRef.current) return;
      retryingRef.current = true;
      setError(null);
      try {
        const accepted = await api.regenerate(session.token, threadId, messageId);
        if (!(await reloadMessages(threadId))) return;
        consume(
          session.token,
          accepted.assistant_message_id,
          accepted.stream_url,
          threadId,
        );
      } catch (caught) {
        handle(caught);
      } finally {
        retryingRef.current = false;
      }
    },
    [session, threadId, consume, reloadMessages, handle],
  );

  const renameThread = useCallback(
    async (id: string, title: string) => {
      if (!session) return;
      try {
        const updated = await api.renameThread(session.token, id, title);
        setThreads((current) =>
          current.map((thread) => (thread.id === id ? updated : thread)),
        );
      } catch (caught) {
        handle(caught);
      }
    },
    [session, handle],
  );

  const summarise = useCallback(async () => {
    if (!session || !threadId) return;
    try {
      const result = await api.summarise(session.token, threadId);
      setError(
        result.summary
          ? "Earlier turns have been summarised."
          : "This conversation is too short to summarise.",
      );
    } catch (caught) {
      handle(caught);
    }
  }, [session, threadId, handle]);

  // ── render ─────────────────────────────────────────────────────────────────
  // The session lives in localStorage, which does not exist during server rendering, so
  // the first paint is deliberately neutral. It still shows the mark rather than nothing:
  // a blank page is indistinguishable from a broken one.
  if (restoring) {
    return (
      <div
        style={{
          display: "grid",
          placeItems: "center",
          minHeight: "100dvh",
          background: "var(--cream)",
        }}
      >
        <div className="splash-logo" style={{ width: 64, height: 64, fontSize: 30 }}>
          B
        </div>
        <span className="sr-only">Loading Bella</span>
      </div>
    );
  }

  // The splash sits in front of the gate, exactly as it did before — tap through the
  // greeting first, then register.
  if (!session) {
    return (
      <>
        {splash && <Splash onDismiss={dismissSplash} />}
        {!splash && <Gate onComplete={register} busy={signingIn} error={authError} />}
      </>
    );
  }

  return (
    <>
      {splash && <Splash onDismiss={dismissSplash} />}

      <div
        className={`sb-overlay ${mobileOpen ? "on" : ""}`}
        onClick={() => setMobileOpen(false)}
      />

      <div id="main" className="show">
        <Sidebar
          threads={threads}
          activeId={threadId}
          user={session.user}
          collapsed={collapsed}
          mobileOpen={mobileOpen}
          onToggleCollapse={() => setCollapsed((is) => !is)}
          onSelect={(id) => {
            setMobileOpen(false);
            void openThread(id);
          }}
          onCreate={newThread}
          onDelete={removeThread}
          onRename={renameThread}
          onSignOut={notYou}
        />

        <div id="chat-area">
          <Topbar
            user={session.user}
            onSearch={() => setSearching(true)}
            onSummarise={summarise}
            onAccount={signOut}
            onToggleSidebar={() => setMobileOpen((open) => !open)}
            canSummarise={messages.length > 4}
          />

          <MessageList
            messages={messages}
            streamingId={streaming}
            userName={session.user.preferred_name}
            onRegenerate={regenerate}
            onCopy={(content) => void navigator.clipboard?.writeText(content)}
          />

          {error && (
            <div
              role="status"
              style={{
                padding: "6px 20px",
                fontSize: 11,
                color: "var(--tmid)",
                textAlign: "center",
              }}
            >
              {error}
            </div>
          )}

          <Composer
            onSend={send}
            onStop={stop}
            streaming={streaming !== null}
            dark={dark}
            onToggleTheme={toggleTheme}
          />
        </div>
      </div>

      {searching && session && (
        <SearchOverlay
          token={session.token}
          onClose={() => setSearching(false)}
          onOpen={(id) => {
            setSearching(false);
            void openThread(id);
          }}
        />
      )}
    </>
  );
}

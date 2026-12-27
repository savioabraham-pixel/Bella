"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import { api, type Memory, type MemoryList } from "@/lib/client";
import { whenOf } from "@/lib/when";
import { Icon } from "@/components/icon";
import { Modal } from "@/components/modal";

/** The API stores no longer ones. */
const FACT_LENGTH = 200;

/** Once React has drawn whatever took the place of the button that was pressed. */
const focus = (id: string) =>
  requestAnimationFrame(() => document.getElementById(id)?.focus());

export function MyMemory({ token, onClose }: { token: string; onClose: () => void }) {
  const [list, setList] = useState<MemoryList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The one memory that is open, and for what. */
  const [open, setOpen] = useState<{ id: string; to: "change" | "forget" } | null>(null);
  const [text, setText] = useState("");

  const load = useCallback(async () => {
    setError(null);
    try {
      setList(await api.listMemories(token));
    } catch {
      setError("Your memory could not be checked. That does not mean that it is empty.");
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function attempt(action: () => Promise<unknown>, focusNext: string) {
    setBusy(true);
    setError(null);
    try {
      await action();
      setOpen(null);
      // Read again, because Bella may have stored something in the meantime.
      setList(await api.listMemories(token));
      focus(focusNext);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  function start(memory: Memory, to: "change" | "forget") {
    setText(memory.content);
    setOpen({ id: memory.id, to });
    focus(`memory-${to}`);
  }

  function leave(id: string, from: "change" | "forget") {
    setOpen(null);
    focus(`${from}-${id}`);
  }

  function row(memory: Memory) {
    if (open?.id === memory.id && open.to === "change") {
      return (
        <form
          className="py-3"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            void attempt(
              () => api.updateMemory(token, memory.id, text),
              `change-${memory.id}`,
            );
          }}
        >
          <input
            id="memory-change"
            className="field"
            aria-label="What Bella should remember"
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={FACT_LENGTH}
            required
          />
          <div className="mt-3 flex justify-end gap-3">
            <button
              type="button"
              className="btn btn-plain"
              onClick={() => leave(memory.id, "change")}
            >
              Cancel
            </button>
            <button className="btn btn-primary" disabled={busy || !text.trim()}>
              Save
            </button>
          </div>
        </form>
      );
    }

    return (
      <div className="flex items-start gap-1 py-3">
        <div className="min-w-0 flex-1 wrap-anywhere">
          <p>{memory.content}</p>
          <p className="mt-0.5 text-sm text-ink-3">
            {whenOf(new Date(memory.created_at), new Date())}
            {memory.sensitivity === "high" && " · Private, so Bella never brings it up"}
          </p>
          {open?.id === memory.id && (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <p className="flex-1">Forget this for good?</p>
              <button
                className="btn btn-plain"
                onClick={() => leave(memory.id, "forget")}
              >
                Keep it
              </button>
              <button
                id="memory-forget"
                className="btn btn-danger"
                disabled={busy}
                onClick={() =>
                  attempt(() => api.forgetMemory(token, memory.id), "my-memory-title")
                }
              >
                Forget it
              </button>
            </div>
          )}
        </div>
        {open?.id !== memory.id && (
          <>
            <button
              id={`change-${memory.id}`}
              className="icon-btn"
              onClick={() => start(memory, "change")}
              aria-label={`Change: ${memory.content}`}
              title="Change"
            >
              <Icon name="pencil" />
            </button>
            <button
              id={`forget-${memory.id}`}
              className="icon-btn"
              onClick={() => start(memory, "forget")}
              aria-label={`Forget: ${memory.content}`}
              title="Forget"
            >
              <Icon name="trash" />
            </button>
          </>
        )}
      </div>
    );
  }

  return (
    <Modal
      label="My Memory"
      onClose={onClose}
      className="my-auto max-h-[85dvh] w-[min(560px,calc(100vw-24px))] overflow-hidden open:flex open:flex-col"
    >
      <div className="flex shrink-0 items-center gap-3 border-b border-line py-3 pr-2 pl-5">
        <h2
          id="my-memory-title"
          tabIndex={-1}
          className="flex-1 font-display text-2xl font-semibold outline-none"
        >
          My Memory
        </h2>
        {list && (
          <p className="text-sm text-ink-2">
            {list.items.length} of {list.limit}
          </p>
        )}
        <button className="icon-btn" onClick={onClose} aria-label="Close my memory">
          <Icon name="close" />
        </button>
      </div>

      <div className="overflow-y-auto p-5">
        <p className="text-ink-2">
          What Bella remembers about you from one conversation to the next. Ask her to
          remember, correct or forget something while you talk, or change it here. She
          should store health, grief, money and the like only when you ask her to.
        </p>

        {error && (
          <div role="alert" className="mt-4">
            <p className="text-danger">{error}</p>
            {!list && (
              <button className="btn btn-plain mt-3" onClick={load}>
                Try again
              </button>
            )}
          </div>
        )}
        {!list && !error && (
          <p role="status" className="mt-4 text-ink-2">
            One moment…
          </p>
        )}

        {list && (
          <>
            <label className="mt-4 flex min-h-11 items-center gap-3 font-medium">
              <input
                id="remembering"
                type="checkbox"
                role="switch"
                className="size-5 shrink-0 accent-gold-ink"
                checked={!list.paused}
                disabled={busy}
                onChange={() =>
                  attempt(() => api.setRemembering(token, list.paused), "remembering")
                }
              />
              Remember new things
            </label>
            <p role="status" className="text-sm text-ink-2">
              {list.paused
                ? "Switched off. Bella still knows what is below, and stores nothing new."
                : list.items.length >= list.limit &&
                  "Your memory is full. Remove something to make room."}
            </p>
            {list.items.length === 0 ? (
              <p className="mt-4 text-ink-2">Bella has not stored anything about you.</p>
            ) : (
              <ul className="mt-2 divide-y divide-line">
                {list.items.map((memory) => (
                  <li key={memory.id}>{row(memory)}</li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

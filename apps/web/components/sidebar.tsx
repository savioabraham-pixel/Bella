"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import type { AuthenticatedUser, Thread } from "@/lib/client";
import { whenOf } from "@/lib/when";
import { Icon } from "@/components/icon";
import { Seal } from "@/components/seal";

const watchConnection = (changed: () => void) => {
  window.addEventListener("online", changed);
  window.addEventListener("offline", changed);
  return () => {
    window.removeEventListener("online", changed);
    window.removeEventListener("offline", changed);
  };
};

/** One conversation. Its title turns into a field while it is being renamed. */
function Row({
  thread,
  active,
  onSelect,
  onDelete,
  onRename,
}: {
  thread: Thread;
  active: boolean;
  onSelect: () => void;
  onDelete: () => void;
  onRename: (title: string) => void;
}) {
  const [renaming, setRenaming] = useState(false);
  /** Enter or Escape when a key ended the renaming, so the focus stays in the list. */
  const [endedBy, setEndedBy] = useState("");

  function save(value: string) {
    const title = value.trim();
    if (title && title !== thread.title) onRename(title);
  }

  if (renaming) {
    return (
      <li>
        <input
          autoFocus
          className="field"
          aria-label="Conversation name"
          maxLength={200}
          defaultValue={thread.title}
          onFocus={(event) => event.target.select()}
          onKeyDown={(event) => {
            if (event.key === "Enter") save(event.currentTarget.value);
            if (event.key === "Enter" || event.key === "Escape") {
              // Only the renaming: not the drawer around it, nor the row that gets the focus.
              event.stopPropagation();
              event.preventDefault();
              setEndedBy(event.key);
              setRenaming(false);
            }
          }}
          onBlur={(event) => {
            save(event.target.value);
            setRenaming(false);
          }}
        />
      </li>
    );
  }

  return (
    <li className="group relative">
      <button
        autoFocus={endedBy !== ""}
        className={`flex w-full items-center gap-3 rounded-xl border p-2 text-start transition-colors group-focus-within:pr-20 group-hover:pr-20 pointer-coarse:pr-24 ${
          active ? "border-gold/60 bg-bubble" : "border-transparent hover:bg-bubble"
        }`}
        aria-current={active ? "page" : undefined}
        onClick={onSelect}
      >
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-mark text-on-mark">
          <Icon name="chat" />
        </span>
        <span className="flex-1">
          <span className="block truncate text-sm font-semibold">{thread.title}</span>
          <span className="block text-xs text-ink-2">
            {whenOf(new Date(thread.last_message_at ?? thread.created_at), new Date())}
          </span>
        </span>
      </button>
      <span className="absolute inset-y-0 right-0.5 flex items-center opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
        <button
          className="icon-btn"
          aria-label={`Rename ${thread.title}`}
          title="Rename"
          onClick={() => {
            setEndedBy("");
            setRenaming(true);
          }}
        >
          <Icon name="pencil" />
        </button>
        <button
          className="icon-btn"
          aria-label={`Delete ${thread.title}`}
          title="Delete"
          onClick={onDelete}
        >
          <Icon name="trash" />
        </button>
      </span>
    </li>
  );
}

/** A column beside the chat on a wide screen, a drawer over it on a phone. */
export function Sidebar({
  threads,
  activeId,
  user,
  open,
  hidden,
  onClose,
  onHide,
  onSelect,
  onCreate,
  onDelete,
  onRename,
}: {
  threads: Thread[];
  activeId: string | null;
  user: AuthenticatedUser;
  /** The drawer, on a phone. */
  open: boolean;
  /** The column, on a wide screen. */
  hidden: boolean;
  onClose: () => void;
  onHide: () => void;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onDelete: (thread: Thread) => void;
  onRename: (id: string, title: string) => void;
}) {
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    return () => document.getElementById("open-menu")?.focus();
  }, [open]);

  const online = useSyncExternalStore(watchConnection, () => navigator.onLine);
  const name = user.preferred_name ?? "back";

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-10 bg-black/50 md:hidden" onClick={onClose} />
      )}

      <nav
        aria-label="Conversations"
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
        }}
        className={`fixed inset-y-0 left-0 z-20 flex w-72 flex-col border-r md:w-65 border-line bg-panel transition-[translate] duration-200 md:visible md:static md:translate-x-0 ${
          open ? "" : "invisible -translate-x-full"
        } ${hidden ? "md:hidden" : ""}`}
      >
        <div className="flex h-15 shrink-0 items-center gap-3 border-b border-line px-4 md:h-17">
          <Seal size={36} small />
          <span className="flex-1 font-display text-xl font-semibold">Bella.ai</span>
          <button
            ref={closeButton}
            className="icon-btn border border-line md:hidden"
            onClick={onClose}
            aria-label="Close conversations"
          >
            <Icon name="close" />
          </button>
          <button
            id="hide-sidebar"
            className="icon-btn border border-line max-md:hidden"
            onClick={onHide}
            aria-label="Hide sidebar"
            title="Hide sidebar"
          >
            <Icon name="left" />
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-3 border-b border-line px-4 py-3">
          <span
            aria-hidden
            className="grid size-9 shrink-0 place-items-center rounded-full border-2 border-gold bg-mark text-sm font-semibold text-on-mark"
          >
            {name.slice(0, 1).toUpperCase()}
          </span>
          <div>
            <p className="truncate text-sm font-semibold">Welcome {name}</p>
            <p className="flex items-center gap-1.5 text-xs text-ink-2">
              <span
                className={`size-1.5 rounded-full ${online ? "bg-gold" : "bg-danger"}`}
              />
              {online ? "Online" : "Offline"}
            </p>
          </div>
        </div>

        <button
          id="new-conversation"
          className="btn btn-primary mx-3.5 my-3 shrink-0 text-sm"
          onClick={onCreate}
        >
          <Icon name="plus" />
          New Conversation
        </button>

        <h2 className="px-4 pt-1 pb-1 text-xs font-bold tracking-widest uppercase">
          Conversations
        </h2>
        <ul className="flex flex-1 flex-col gap-1 overflow-y-auto px-2 pt-1 pb-[max(16px,env(safe-area-inset-bottom))]">
          {threads.map((thread) => (
            <Row
              key={thread.id}
              thread={thread}
              active={thread.id === activeId}
              onSelect={() => onSelect(thread.id)}
              onDelete={() => onDelete(thread)}
              onRename={(title) => onRename(thread.id, title)}
            />
          ))}
          {threads.length === 0 && (
            <li className="py-3 text-center text-xs text-ink-2">No conversations yet</li>
          )}
        </ul>
      </nav>
    </>
  );
}

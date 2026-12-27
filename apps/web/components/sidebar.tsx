"use client";

import { useEffect, useRef, useState } from "react";

import type { AuthenticatedUser, Thread } from "@/lib/client";
import { applyTheme, readTheme, type Theme } from "@/lib/theme";
import { WHEN, whenOf } from "@/lib/when";
import { Icon } from "@/components/icon";
import { Seal } from "@/components/seal";

const THEMES: { value: Theme; label: string }[] = [
  { value: "system", label: "Device" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

function ThemePicker() {
  const [theme, setTheme] = useState(readTheme);
  return (
    <fieldset className="px-3 pt-2 pb-3">
      <legend className="float-left mb-2 text-sm text-ink-2">Theme</legend>
      <div className="clear-both grid grid-cols-3 rounded-lg bg-panel p-1">
        {THEMES.map(({ value, label }) => (
          <label
            key={value}
            className="grid min-h-9 place-items-center rounded-md text-sm text-ink-2 has-checked:bg-raised has-checked:font-medium has-checked:text-ink has-checked:ring-1 has-checked:ring-edge has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-gold-ink"
          >
            <input
              type="radio"
              name="theme"
              className="sr-only"
              checked={theme === value}
              onChange={() => {
                applyTheme(value);
                setTheme(value);
              }}
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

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
          defaultValue={thread.title}
          onFocus={(event) => event.target.select()}
          onKeyDown={(event) => {
            if (event.key === "Enter") save(event.currentTarget.value);
            if (event.key === "Enter" || event.key === "Escape") {
              // Only the renaming, not the menu around it.
              event.stopPropagation();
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
        className={`menu-item group-focus-within:pr-20 group-hover:pr-20 pointer-coarse:pr-24 ${
          active ? "bg-raised font-medium ring-1 ring-line" : "text-ink-2"
        }`}
        aria-current={active ? "page" : undefined}
        onClick={onSelect}
      >
        <span className="truncate">{thread.title}</span>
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
  onSearch,
  onDelete,
  onRename,
  onSignOut,
  onSwitchAccount,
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
  onSearch: () => void;
  onDelete: (thread: Thread) => void;
  onRename: (id: string, title: string) => void;
  onSignOut: () => void;
  onSwitchAccount: () => void;
}) {
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    closeButton.current?.focus();
    return () => document.getElementById("open-menu")?.focus();
  }, [open]);

  const now = new Date();
  const groups = WHEN.map((when) => ({
    when,
    items: threads.filter(
      (thread) =>
        whenOf(new Date(thread.last_message_at ?? thread.created_at), now) === when,
    ),
  })).filter((group) => group.items.length > 0);

  const name = user.preferred_name ?? "You";

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-10 bg-black/50 md:hidden" onClick={onClose} />
      )}

      <nav
        aria-label="Conversations"
        onKeyDown={(event) => {
          // The first Escape belongs to the account menu, when that is open.
          const menu = document.getElementById("account-menu");
          if (event.key === "Escape" && !menu?.matches(":popover-open")) onClose();
        }}
        className={`fixed inset-y-0 left-0 z-20 flex w-72 flex-col border-r border-line bg-panel transition-[translate] duration-200 md:visible md:static md:translate-x-0 ${
          open ? "" : "invisible -translate-x-full"
        } ${hidden ? "md:hidden" : ""}`}
      >
        <div className="flex h-14 shrink-0 items-center gap-3 pr-2 pl-4">
          <Seal size={32} />
          <span className="flex-1 font-display text-2xl font-semibold">Bella.ai</span>
          <button
            ref={closeButton}
            className="icon-btn md:hidden"
            onClick={onClose}
            aria-label="Close conversations"
          >
            <Icon name="close" />
          </button>
          <button
            id="hide-sidebar"
            className="icon-btn max-md:hidden"
            onClick={onHide}
            aria-label="Hide sidebar"
            title="Hide sidebar"
          >
            <Icon name="sidebar" />
          </button>
        </div>

        <div className="flex flex-col gap-1 px-2 pt-2">
          <button
            id="new-conversation"
            className="menu-item font-medium"
            onClick={onCreate}
          >
            <Icon name="plus" />
            New conversation
          </button>
          <button className="menu-item text-ink-2" onClick={onSearch}>
            <Icon name="search" />
            <span className="flex-1">Search</span>
            <kbd className="rounded border border-line px-1.5 font-body text-xs text-ink-3 pointer-coarse:hidden">
              Ctrl K
            </kbd>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-2 pb-4">
          {groups.map(({ when, items }) => (
            <section key={when} aria-label={when}>
              <h2 className="px-3 pt-6 pb-2 text-sm text-ink-3">{when}</h2>
              <ul className="flex flex-col gap-1">
                {items.map((thread) => (
                  <Row
                    key={thread.id}
                    thread={thread}
                    active={thread.id === activeId}
                    onSelect={() => onSelect(thread.id)}
                    onDelete={() => onDelete(thread)}
                    onRename={(title) => onRename(thread.id, title)}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="border-t border-line p-2 pb-[max(8px,env(safe-area-inset-bottom))]">
          <button className="menu-item" popoverTarget="account-menu">
            <span
              aria-hidden
              className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-sm font-medium text-on-primary"
            >
              {name.slice(0, 1).toUpperCase()}
            </span>
            <span className="flex-1 truncate">
              {name}
              <span className="sr-only">, your account</span>
            </span>
            <Icon name="account" />
          </button>
          <div
            id="account-menu"
            popover="auto"
            className="inset-auto bottom-16 left-2 w-68 rounded-2xl border border-line bg-raised p-2 text-ink shadow-xl pointer-coarse:bottom-20"
          >
            <p className="px-3 pt-1 pb-2 text-sm text-ink-3">
              Your ID: {user.display_id}
            </p>
            <ThemePicker />
            <a className="menu-item" href="/legal" target="_blank" rel="noreferrer">
              <Icon name="text" />
              Privacy and terms
            </a>
            <button className="menu-item" onClick={onSwitchAccount}>
              <Icon name="swap" />
              Not you? Switch account
            </button>
            <button className="menu-item" onClick={onSignOut}>
              <Icon name="signOut" />
              Sign out
            </button>
          </div>
        </div>
      </nav>
    </>
  );
}

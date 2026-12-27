"use client";

import { useSyncExternalStore } from "react";

import { applyTheme, readTheme, watchTheme, type Theme } from "@/lib/theme";
import { Icon } from "@/components/icon";

const THEMES: { value: Theme; label: string }[] = [
  { value: "system", label: "Device" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

function ThemePicker() {
  const theme = useSyncExternalStore(watchTheme, readTheme);
  return (
    <fieldset className="px-3 pt-2 pb-3">
      <legend className="float-left mb-2 text-sm text-ink-2">Theme</legend>
      <div className="clear-both grid grid-cols-3 rounded-lg bg-page p-1">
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
              onChange={() => applyTheme(value)}
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function AccountMenu({
  onProfile,
  onMemory,
  onFeedback,
  onSignOut,
  onSwitchAccount,
  onDownload,
  onDeleteAccount,
}: {
  onProfile: () => void;
  onMemory: () => void;
  onFeedback: () => void;
  onSignOut: () => void;
  onSwitchAccount: () => void;
  onDownload: () => void;
  onDeleteAccount: () => void;
}) {
  return (
    <>
      <button
        id="open-account"
        className="tool-btn"
        popoverTarget="account-menu"
        aria-label="My account"
        title="My account"
      >
        <Icon name="person" />
      </button>
      <div
        id="account-menu"
        popover="auto"
        className="inset-auto top-18 right-3 max-h-[calc(100dvh-5.25rem)] w-72 overflow-y-auto rounded-2xl border border-line bg-raised p-2 text-ink shadow-xl"
      >
        <h2 className="px-3 pt-1 pb-1 font-display text-xl font-semibold">My Account</h2>
        <ThemePicker />
        <button
          className="menu-item"
          popoverTarget="account-menu"
          popoverTargetAction="hide"
          onClick={onProfile}
        >
          <Icon name="person" />
          My Profile
        </button>
        <button
          className="menu-item"
          popoverTarget="account-menu"
          popoverTargetAction="hide"
          onClick={onMemory}
        >
          <Icon name="memory" />
          My Memory
        </button>
        <button
          className="menu-item"
          popoverTarget="account-menu"
          popoverTargetAction="hide"
          onClick={onFeedback}
        >
          <Icon name="mail" />
          Send feedback
        </button>
        <a className="menu-item" href="/legal" target="_blank" rel="noreferrer">
          <Icon name="text" />
          Privacy and terms
        </a>
        <button
          className="menu-item"
          popoverTarget="account-menu"
          popoverTargetAction="hide"
          onClick={onDownload}
        >
          <Icon name="download" />
          Download my data
        </button>
        <button className="menu-item" onClick={onSwitchAccount}>
          <Icon name="swap" />
          Not you? Switch account
        </button>
        <button className="menu-item" onClick={onSignOut}>
          <Icon name="signOut" />
          Sign out
        </button>
        <button
          className="menu-item mt-1 text-danger"
          popoverTarget="account-menu"
          popoverTargetAction="hide"
          onClick={onDeleteAccount}
        >
          <Icon name="trash" />
          Delete my account
        </button>
      </div>
    </>
  );
}

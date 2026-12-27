"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

import type { AuthenticatedUser } from "@/lib/client";
import { applyTheme, isDark, watchTheme } from "@/lib/theme";
import { thoughtFor } from "@/lib/thoughts";
import { Icon } from "@/components/icon";

const cell =
  "flex h-full flex-col justify-center border-r border-line px-2 text-center lg:px-4";

/** Who, when and a thought for the day, as on the old page. */
export function Topbar({
  user,
  title,
  sidebarHidden,
  canSummarise,
  onOpenMenu,
  onShowSidebar,
  onSearch,
  onSummarise,
  children,
}: {
  user: AuthenticatedUser;
  /** The open conversation. The list shows it, so here it is for screen readers. */
  title: string;
  sidebarHidden: boolean;
  canSummarise: boolean;
  onOpenMenu: () => void;
  onShowSidebar: () => void;
  onSearch: () => void;
  onSummarise: () => void;
  /** The account menu. */
  children: ReactNode;
}) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 5_000);
    return () => clearInterval(timer);
  }, []);

  const dark = useSyncExternalStore(watchTheme, isDark);
  const switchTheme = `Switch to the ${dark ? "light" : "dark"} theme`;

  return (
    <header className="flex h-15 shrink-0 items-center border-b border-line bg-panel md:h-17">
      <h1 className="sr-only">{title}</h1>
      <button
        id="open-menu"
        className="icon-btn ml-2 border border-line md:hidden"
        onClick={onOpenMenu}
        aria-label="Open conversations"
      >
        <Icon name="menu" />
      </button>
      {sidebarHidden && (
        <button
          // It takes the place of the button that was just pressed.
          autoFocus
          className="icon-btn ml-3 border border-line max-md:hidden"
          onClick={onShowSidebar}
          aria-label="Show sidebar"
          title="Show sidebar"
        >
          <Icon name="menu" />
        </button>
      )}

      <div className={`${cell} max-md:flex-1 max-md:border-0 max-md:text-start md:w-44`}>
        <p className="truncate text-sm font-semibold">
          <span className="max-[27rem]:hidden">Welcome </span>
          {user.preferred_name ?? "back"}
        </p>
        <p className="truncate text-xs text-ink-2">{user.display_id}</p>
      </div>

      <div className={`${cell} w-32 shrink-0 lg:w-40 max-md:hidden [&_svg]:size-3.5`}>
        <p className="flex items-center justify-center gap-1.5 text-sm font-semibold">
          <Icon name="calendar" />
          {now.toLocaleDateString("en-GB", {
            weekday: "short",
            day: "numeric",
            month: "short",
          })}
        </p>
        <p className="flex items-center justify-center gap-1.5 text-xs text-ink-2">
          <Icon name="clock" />
          {now.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
        </p>
      </div>

      <div className={`${cell} flex-1 max-lg:invisible max-lg:px-0 max-md:hidden`}>
        <p className="truncate text-sm font-semibold">Bella&apos;s Food For Thought</p>
        <p className="truncate text-xs text-ink-2">“{thoughtFor(now)}”</p>
      </div>

      <div className="flex shrink-0 gap-2 px-3 md:px-4">
        <button
          className="tool-btn"
          onClick={onSearch}
          aria-label="Search conversations"
          title="Search conversations (Ctrl K)"
        >
          <Icon name="search" />
        </button>
        {canSummarise && (
          <button
            className="tool-btn"
            onClick={onSummarise}
            aria-label="Summarise this conversation"
            title="Summarise this conversation"
          >
            <Icon name="summary" />
          </button>
        )}
        {/* The smallest phones have no room for it. My account has the same choice. */}
        <button
          className="tool-btn max-[22rem]:hidden"
          onClick={() => applyTheme(dark ? "light" : "dark")}
          aria-label={switchTheme}
          title={switchTheme}
        >
          <Icon name={dark ? "sun" : "moon"} />
        </button>
        {children}
      </div>
    </header>
  );
}

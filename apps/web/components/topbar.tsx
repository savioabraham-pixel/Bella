import { Icon } from "@/components/icon";

export function Topbar({
  title,
  sidebarHidden,
  canSummarise,
  onOpenMenu,
  onShowSidebar,
  onSearch,
  onSummarise,
}: {
  title: string;
  sidebarHidden: boolean;
  canSummarise: boolean;
  onOpenMenu: () => void;
  onShowSidebar: () => void;
  onSearch: () => void;
  onSummarise: () => void;
}) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-1 border-b border-line px-2 md:px-4">
      <button
        id="open-menu"
        className="icon-btn md:hidden"
        onClick={onOpenMenu}
        aria-label="Open conversations"
      >
        <Icon name="menu" />
      </button>
      {sidebarHidden && (
        <button
          // It takes the place of the button that was just pressed.
          autoFocus
          className="icon-btn max-md:hidden"
          onClick={onShowSidebar}
          aria-label="Show sidebar"
          title="Show sidebar"
        >
          <Icon name="sidebar" />
        </button>
      )}

      <h1 className="flex-1 truncate px-2 font-medium">{title}</h1>

      {canSummarise && (
        <button
          className="icon-btn"
          onClick={onSummarise}
          aria-label="Summarise this conversation"
          title="Summarise this conversation"
        >
          <Icon name="summary" />
        </button>
      )}
      <button
        className={`icon-btn ${sidebarHidden ? "" : "md:hidden"}`}
        onClick={onSearch}
        aria-label="Search conversations"
        title="Search conversations"
      >
        <Icon name="search" />
      </button>
    </header>
  );
}

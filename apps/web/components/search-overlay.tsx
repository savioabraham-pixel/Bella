"use client";

import { useEffect, useState } from "react";

import { api, type SearchHit } from "@/lib/client";
import { Icon } from "@/components/icon";
import { Modal } from "@/components/modal";

/**
 * Search across every conversation, with Postgres full-text search.
 *
 * Snippets arrive from `ts_headline` with `<b>` around the matched terms. They are split
 * on those tags and rebuilt as elements rather than injected as HTML — the markup is the
 * database's, but it still does not get to be HTML in this page.
 */
function Snippet({ html }: { html: string }) {
  return html.split(/(<b>.*?<\/b>)/g).map((part, index) =>
    part.startsWith("<b>") ? (
      <mark key={index} className="bg-transparent font-medium text-gold-ink underline">
        {part.replace(/<\/?b>/g, "")}
      </mark>
    ) : (
      <span key={index}>{part}</span>
    ),
  );
}

export function SearchOverlay({
  token,
  onClose,
  onOpen,
}: {
  token: string;
  onClose: () => void;
  onOpen: (threadId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [status, setStatus] = useState("");

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setHits([]);
      setStatus("");
      return;
    }
    // One request per pause, not one per key, and only the latest answer counts.
    let stale = false;
    const timer = setTimeout(async () => {
      setStatus("Searching…");
      try {
        const { items } = await api.search(token, trimmed);
        if (stale) return;
        setHits(items);
        setStatus(
          items.length === 0
            ? `Nothing found for “${trimmed}”`
            : `${items.length} ${items.length === 1 ? "result" : "results"}`,
        );
      } catch {
        if (!stale) setStatus("The search did not work. Please try again.");
      }
    }, 250);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query, token]);

  return (
    <Modal
      label="Search conversations"
      onClose={onClose}
      className="mt-[10dvh] max-h-[70dvh] w-[min(600px,calc(100vw-24px))] overflow-hidden open:flex open:flex-col"
    >
      <div className="flex shrink-0 items-center gap-3 border-b border-line pr-2 pl-4">
        <Icon name="search" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search conversations"
          aria-label="Search conversations"
          maxLength={200}
          className="h-14 flex-1 text-base outline-none placeholder:text-ink-3"
        />
        <button className="icon-btn" onClick={onClose} aria-label="Close search">
          <Icon name="close" />
        </button>
      </div>

      <div className="overflow-y-auto p-2">
        <p role="status" className="px-3 py-2 text-sm text-ink-3">
          {status || "Search the words of every conversation"}
        </p>
        <ul>
          {hits.map((hit) => (
            <li key={hit.message_id ?? hit.thread_id}>
              <button
                className="menu-item flex-col items-start gap-0.5 py-2"
                onClick={() => onOpen(hit.thread_id)}
              >
                <span className="w-full truncate font-medium">{hit.thread_title}</span>
                <span className="line-clamp-2 text-sm text-ink-2">
                  <Snippet html={hit.snippet} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}

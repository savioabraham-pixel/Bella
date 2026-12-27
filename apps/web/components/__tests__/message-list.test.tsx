import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { MessageList } from "@/components/message-list";
import type { Message } from "@/lib/client";
import type { Language } from "@/lib/language";

const row = (seq: number, over: Partial<Message>): Message => ({
  id: `m${seq}`,
  thread_id: "t",
  seq,
  role: "assistant",
  content: "",
  status: "complete",
  model: null,
  finish_reason: null,
  created_at: "2026-01-01T00:00:00Z",
  ...over,
});

const question = row(1, { role: "user", content: "hello" });

const render = (
  messages: Message[],
  streamingId: string | null = null,
  language?: Language | null,
) =>
  renderToStaticMarkup(
    <MessageList
      messages={messages}
      streamingId={streamingId}
      userName={null}
      onRegenerate={() => undefined}
      onCopy={() => undefined}
      language={language}
      onLanguage={() => undefined}
    />,
  );

const retryButtons = (html: string) => html.split("Try again").length - 1;

describe("trying a reply again", () => {
  it("is offered on the newest reply only", () => {
    const html = render([
      question,
      row(2, { content: "older" }),
      row(3, { role: "user", content: "and?" }),
      row(4, { content: "newest" }),
    ]);

    expect(retryButtons(html)).toBe(1);
    expect(html.indexOf("Try again")).toBeGreaterThan(html.indexOf("newest"));
  });

  it("is offered after a reply that was stopped before its first word", () => {
    const html = render([question, row(2, { status: "cancelled" })]);

    expect(html).toContain("You stopped this reply");
    expect(retryButtons(html)).toBe(1);
  });

  it("is not offered while the reply is being written", () => {
    const html = render([question, row(2, { status: "pending" })], "m2");

    expect(html).toContain("Bella is thinking");
    expect(retryButtons(html)).toBe(0);
  });
});

describe("the language button", () => {
  const reply = row(2, { content: "older" });
  const newest = [
    question,
    reply,
    row(3, { role: "user", content: "and?" }),
    row(4, { content: "newest" }),
  ];

  it("is under the newest reply only, and on an empty page", () => {
    const html = render(newest, null, "hi");

    expect(html.split("<select").length - 1).toBe(1);
    expect(html.indexOf("<select")).toBeGreaterThan(html.indexOf("newest"));
    expect(html).toContain('<option value="hi" lang="hi" selected="">हिन्दी</option>');
    expect(render([], null, null)).toContain(
      '<option value="" selected="">Language: automatic',
    );
  });

  it("stays away while the choice is not known, rather than show a guess", () => {
    expect(render(newest)).not.toContain("<select");
    expect(render([])).not.toContain("<select");
  });
});

it("does not show a finished reply with no words as still thinking", () => {
  const html = render([question, row(2, { status: "complete", content: " " })]);

  expect(html).not.toContain("Bella is thinking");
  expect(html).toContain("That reply did not finish");
});

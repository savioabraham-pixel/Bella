import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { MessageList } from "@/components/message-list";
import type { Message } from "@/lib/client";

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

const render = (messages: Message[], streamingId: string | null = null) =>
  renderToStaticMarkup(
    <MessageList
      messages={messages}
      streamingId={streamingId}
      userName={null}
      onRegenerate={() => undefined}
      onCopy={() => undefined}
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

it("does not show a finished reply with no words as still thinking", () => {
  const html = render([question, row(2, { status: "complete", content: " " })]);

  expect(html).not.toContain("Bella is thinking");
  expect(html).toContain("That reply did not finish");
});

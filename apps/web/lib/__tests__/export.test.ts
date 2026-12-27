import { expect, it } from "vitest";

import { asPage } from "@/lib/export";

const at = (minute: number) => `2026-12-27T10:0${minute}:00Z`;

const page = asPage({
  users: [{ email: "asha@example.test", phone_e164: null, created_at: at(0) }],
  profiles: [{ preferred_name: "Asha", gender: "non_binary" }],
  threads: [
    { id: "t2", title: "Second", created_at: at(5) },
    { id: "t1", title: "<script>alert(1)</script>", created_at: at(1) },
  ],
  messages: [
    { thread_id: "t1", seq: 2, role: "assistant", content: "Hello", created_at: at(3) },
    { thread_id: "t1", seq: 1, role: "user", content: "1 < 2 & 3", created_at: at(2) },
    { thread_id: "t2", seq: 1, role: "assistant", content: "", created_at: at(6) },
  ],
  memories: [{ content: "Likes <b>tea</b>", created_at: at(4) }],
  consents: [{ kind: "privacy" }],
});

it("shows memories, conversations and messages in the order they happened", () => {
  const spots = ["Likes", "1 &#60; 2 &#38; 3", "Hello", "Second"].map((part) =>
    page.indexOf(part),
  );
  expect(spots.every((spot) => spot > 0)).toBe(true);
  expect(spots).toEqual(spots.toSorted((a, b) => a - b));
});

it("keeps what people wrote from becoming part of the page", () => {
  expect(page).not.toContain("<script");
  expect(page).toContain("&#60;script&#62;");
});

it("leaves out what is not known, and keeps every record", () => {
  expect(page).not.toContain("Mobile number");
  expect(page).toContain("&#34;kind&#34;: &#34;privacy&#34;");
});

/** What `GET /me/export` returns: every row held about somebody, by table. */
export type ExportedData = Record<string, Record<string, unknown>[]>;

const text = (value: unknown) =>
  String(value ?? "").replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);

const when = (value: unknown) =>
  new Date(String(value)).toLocaleString("en-GB", {
    dateStyle: "long",
    timeStyle: "short",
  });

const inOrder = (rows: Record<string, unknown>[], by: string) =>
  [...rows].sort((a, b) => (String(a[by]) < String(b[by]) ? -1 : 1));

const STYLE = `
  :root { color-scheme: light dark }
  body { max-width: 42rem; margin: 3rem auto; padding: 0 1.25rem; font: 1rem/1.6 system-ui, sans-serif }
  h2 { margin-top: 3rem }
  dt, time { font-size: .875rem; opacity: .75 }
  dd { margin: 0 0 .75rem }
  p, pre { white-space: pre-wrap; overflow-wrap: anywhere }
`;

/**
 * One page that opens on any phone or computer without Bella: the details, memories and
 * conversations to read, and at the end every row as JSON, for moving to another service.
 */
export function asPage(data: ExportedData): string {
  const user = data.users?.[0] ?? {};
  const profile = data.profiles?.[0] ?? {};
  const name = text(profile.preferred_name ?? "You");

  const details = [
    ["Name", profile.full_name],
    ["What Bella calls you", profile.preferred_name],
    ["Email address", user.email],
    ["Mobile number", user.phone_e164],
    ["Gender", String(profile.gender ?? "").replace("_", " ")],
    ["Date of birth", profile.date_of_birth],
    ["Time zone", user.timezone],
    ["Your ID", user.display_id],
    ["Joined", when(user.created_at)],
  ]
    .filter(([, value]) => value)
    .map(([label, value]) => `<dt>${text(label)}</dt><dd>${text(value)}</dd>`);

  const conversations = inOrder(data.threads ?? [], "created_at").map((thread) => {
    const messages = (data.messages ?? [])
      .filter((message) => message.thread_id === thread.id && message.content)
      .sort((a, b) => Number(a.seq) - Number(b.seq))
      .map(
        (message) =>
          `<p><strong>${message.role === "user" ? name : "Bella"}</strong> ` +
          `<time>${when(message.created_at)}</time>\n${text(message.content)}</p>`,
      );
    return `<h3>${text(thread.title)}</h3>${messages.join("")}`;
  });

  const memories = inOrder(data.memories ?? [], "created_at").map(
    (memory) => `<li>${text(memory.content)}</li>`,
  );

  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Your data from Bella</title>
<style>${STYLE}</style>
<h1>Your data from Bella</h1>
<p>Everything Bella holds about you on ${when(new Date())}.</p>
<h2>About you</h2>
<dl>${details.join("")}</dl>
<h2>What Bella remembers about you</h2>
${memories.length ? `<ul>${memories.join("")}</ul>` : "<p>Nothing yet.</p>"}
<h2>Your conversations</h2>
${conversations.join("") || "<p>None yet.</p>"}
<h2>Every record</h2>
<p>The same again and the rest, such as your sign-ins, your feedback and what you agreed to, in a form that other programs can read.</p>
<details><summary>Show</summary><pre>${text(JSON.stringify(data, null, 2))}</pre></details>
</html>`;
}

export function saveFile(name: string, page: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([page], { type: "text/html" }));
  link.download = name;
  link.click();
  // Not at once: some browsers only start reading it after the click has ended.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

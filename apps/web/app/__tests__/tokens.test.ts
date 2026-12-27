import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** The colours of globals.css by name, as [light, dark]. */
const css = readFileSync(new URL("../globals.css", import.meta.url), "utf8");
const tokens = Object.fromEntries(
  [...css.matchAll(/--([\w-]+): light-dark\((#\w{6}), (#\w{6})\)/g)].map(
    ([, name, light, dark]) => [name, [light, dark]],
  ),
) as Record<string, [string, string]>;

it("gives older phones the same light colours", () => {
  const [, fallback = ""] = css.split("@supports not (color: light-dark(red, red))");
  for (const [name, [light]] of Object.entries(tokens)) {
    expect(fallback).toContain(`--${name}: ${light};`);
  }
});

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [dark = 0, light = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
}

describe.each([
  ["light", 0],
  ["dark", 1],
] as const)("the %s theme", (_theme, at) => {
  const surfaces = ["page", "panel", "raised", "bubble"];
  const pairs = [
    ...["ink", "ink-2", "ink-3", "gold-ink", "danger"].flatMap((text) =>
      surfaces.map((surface) => [text, surface, 4.5] as const),
    ),
    ["on-primary", "primary", 4.5] as const,
    ["on-mark", "mark", 4.5] as const,
    ["on-you", "you", 4.5] as const,
    // WCAG 1.4.11: the outline that shows where a field is.
    ["edge", "page", 3] as const,
    ["edge", "raised", 3] as const,
  ];

  it.each(pairs)("%s can be read on %s", (text, surface, needed) => {
    const [a, b] = [tokens[text]?.[at], tokens[surface]?.[at]];
    if (!a || !b) throw new Error(`no colour for ${text} or ${surface}`);
    expect(contrast(a, b)).toBeGreaterThanOrEqual(needed);
  });
});

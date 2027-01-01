// oxlint-disable effecttsgo/node-builtin-import -- a plain test that scans the style files once.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { expect, it } from "vite-plus/test";

// Already there when speed was measured on 2026-12-29, not timed one by one. Put a check first instead of adding here.
const KNOWN = [
  "classicLayout.css: div:has(> div > .composer-tiptap)",
  "classicLayout.css: span:has([data-composer-control-label])",
  "classicLayout.css: div:has(> [data-thread-details-unit])",
  "classicLayout.css: div:first-child:has(> h3)",
  "classicLayout.css: span:has(> svg)",
  'components/ContextChip.css: :has(+ [data-slot="context-chip-label"])',
  "components/chat/ComposerAttachmentStrip.css: :has(+ [data-composer-chip-remove])",
  "components/settings/SettingsColumn.css: :has(> h3)",
];

function selectorsIn(css: string): string[] {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/"[^"\n]*"|'[^'\n]*'/g, (text) => text.replace(/[{};]/g, "_"))
    .split(/(?<=[{};])/)
    .filter((part) => part.endsWith("{"))
    .map((part) => part.slice(0, -1).replace(/\s+/g, " ").trim())
    .filter((selector) => !selector.startsWith("@"));
}

/** The parts between combinators and commas, such as `a:has(> b)` in `.x > a:has(> b), .y`. */
function compoundsIn(selector: string): string[] {
  const compounds = [""];
  let depth = 0;
  for (const char of selector) {
    if (char === "(" || char === "[") depth++;
    if (char === ")" || char === "]") depth--;
    if (depth === 0 && /[\s>+~,]/.test(char)) compounds.push("");
    else compounds[compounds.length - 1] += char;
  }
  return compounds
    .filter(Boolean)
    .map((compound) => compound.replaceAll("( ", "(").replaceAll(" )", ")"));
}

function without(compound: string, pseudo: ":has(" | ":not("): string {
  const start = compound.indexOf(pseudo);
  if (start === -1) return compound;
  let end = start + pseudo.length;
  for (let depth = 1; depth > 0 && end < compound.length; end++) {
    if (compound[end] === "(") depth++;
    if (compound[end] === ")") depth--;
  }
  return without(compound.slice(0, start) + compound.slice(end), pseudo);
}

/** True when the browser has to try `:has()` on most elements, or restyles the page from its root. */
function isCostly(compound: string): boolean {
  if (!compound.includes(":has(")) return false;
  if (/^(:root|html|body)\b/.test(compound)) return true;
  const rest = without(without(compound, ":has("), ":not(");
  if (/[.#[&]/.test(rest)) return false;
  const tags = rest.match(/(?<![:\w-])[a-z][\w-]*/g) ?? [];
  return tags.length === 0 || tags.some((tag) => tag === "div" || tag === "span");
}

const costlyIn = (css: string) => selectorsIn(css).flatMap(compoundsIn).filter(isCostly);

it("finds the kinds of :has() rule that made the app slow, and accepts their fixes", () => {
  const slow = [
    ":has(> [data-settings-pane]) [inert] [data-workspace-titlebar-controls] {}",
    '[data-slot="composer-host"] + :has([data-slot="composer-context-strip"]) {}',
    '*:has(+ [data-slot="sidebar-footer"] > [data-sidebar-notices]:not([inert])) {}',
    ":is([data-details-stack], [data-workspace-tray]) > :has([data-thread-details-block]) ~ * {}",
    ":root:is([data-audible], :has(audio:playing:not(:muted, :buffering))) {}",
    "x { > div:has([data-composer-shortcut]) {} }",
  ];
  const fixed = [
    ':is([data-slot="composer-host"] + *):has([data-slot="composer-context-strip"]) {}',
    "x { > div:where([data-strip] > *):has([data-composer-shortcut]) {} }",
    "[data-tray] > :is([data-rows], [data-meters]):has([data-block]:not(:empty)) ~ [data-rows] {}",
    ":root:is([data-music-playing], [data-audible]) {}",
  ];
  expect(slow.filter((css) => costlyIn(css).length === 0)).toEqual([]);
  expect(fixed.filter((css) => costlyIn(css).length > 0)).toEqual([]);
});

it("has no new :has() rule that makes the browser check the whole page", () => {
  const root = import.meta.dirname;
  const costly = NodeFS.readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".css"))
    .flatMap((file) =>
      costlyIn(NodeFS.readFileSync(NodePath.join(root, file), "utf8")).map(
        (compound) => `${file.replaceAll("\\", "/")}: ${compound}`,
      ),
    );
  // To fix a hit, name the element first: `:is(a + *):has(b)` instead of `a + :has(b)`.
  expect([...new Set(costly)].toSorted()).toEqual(KNOWN.toSorted());
});

"use client";

import { Bold, Heading1, Heading2, Heading3, Italic, Link2, List, Pilcrow, Tag } from "lucide-react";

import { cn } from "@/lib/utils";

const BLOCK_PREFIX_RE = /^(#{1,4}\s+|>\s+|[-*]\s+)/;

const BLOCKS = [
  { key: "h1", prefix: "# ", icon: Heading1, title: "Display heading — the biggest type on the page" },
  { key: "h2", prefix: "## ", icon: Heading2, title: "Section heading" },
  { key: "h3", prefix: "### ", icon: Heading3, title: "Sub-heading" },
  { key: "h4", prefix: "#### ", icon: Tag, title: "Small label" },
  { key: "lead", prefix: "> ", icon: Pilcrow, title: "Lead paragraph — larger body text" },
  { key: "list", prefix: "- ", icon: List, title: "Bullet list" },
];

const INLINE = [
  { key: "bold", wrap: ["**", "**"], icon: Bold, title: "Bold" },
  { key: "italic", wrap: ["*", "*"], icon: Italic, title: "Italic" },
  { key: "link", wrap: ["[", "](https://)"], icon: Link2, title: "Link" },
];

// Sets (or toggles off) one block style on every line the selection touches.
function applyBlock(text, start, end, prefix) {
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const nextBreak = text.indexOf("\n", end);
  const lineEnd = nextBreak === -1 ? text.length : nextBreak;
  const lines = text.slice(lineStart, lineEnd).split("\n");
  const allSet = lines.every((l) => !l.trim() || l.startsWith(prefix));
  const next = lines
    .map((l) => {
      if (!l.trim()) return l;
      const bare = l.replace(BLOCK_PREFIX_RE, "");
      return allSet ? bare : prefix + bare;
    })
    .join("\n");
  return {
    text: text.slice(0, lineStart) + next + text.slice(lineEnd),
    start: lineStart,
    end: lineStart + next.length,
  };
}

function applyInline(text, start, end, [open, close]) {
  const picked = text.slice(start, end) || "text";
  return {
    text: text.slice(0, start) + open + picked + close + text.slice(end),
    start: start + open.length,
    end: start + open.length + picked.length,
  };
}

// Formatting buttons for a markdown rich-text textarea; they edit the text and keep the selection.
export function RichTextToolbar({ textareaRef, value, onChange, className }) {
  const run = (fn) => {
    const el = textareaRef?.current;
    const text = value || "";
    const start = el ? el.selectionStart : text.length;
    const end = el ? el.selectionEnd : text.length;
    const res = fn(text, start, end);
    onChange(res.text);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(res.start, res.end);
    });
  };

  const button = (item, onClick) => {
    const Icon = item.icon;
    return (
      <button
        key={item.key}
        type="button"
        title={item.title}
        aria-label={item.title}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClick}
        className="flex h-7 w-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-surface-active hover:text-foreground"
      >
        <Icon className="h-3.5 w-3.5" />
      </button>
    );
  };

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-0.5 rounded-md border border-border bg-surface-subtle p-0.5",
        className,
      )}
    >
      {BLOCKS.map((b) => button(b, () => run((t, s, e) => applyBlock(t, s, e, b.prefix))))}
      <span aria-hidden className="mx-1 h-4 w-px bg-border" />
      {INLINE.map((i) => button(i, () => run((t, s, e) => applyInline(t, s, e, i.wrap))))}
    </div>
  );
}

export const RICHTEXT_HINT =
  "Use the toolbar, or type # display, ## heading, ### sub-heading, > lead, - lists, **bold**, *italic* and [links](https://…).";

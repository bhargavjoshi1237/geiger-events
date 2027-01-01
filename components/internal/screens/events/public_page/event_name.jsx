"use client";

import { Fragment, createContext, useContext } from "react";

import { markLines, resolveMark } from "@/lib/events/page_look";

const MARKS = {
  accent: { color: "var(--ev-accent, var(--primary))" },
  muted: { color: "var(--text-secondary)" },
  italic: { fontStyle: "italic" },
};

export const TitleMarkContext = createContext(null);

// A title, or a line of it, with the piece the organiser wants to stand out.
export function MarkedTitle({ children }) {
  return <MarkedLines lines={[String(children ?? "")]} />;
}

// A title written over several lines, each drawn by `line`. What stands out can run on from one into the next.
export function MarkedLines({ lines, line = (content) => content }) {
  const mark = resolveMark(useContext(TitleMarkContext));
  return markLines(lines, mark).map(([before, marked, after], i) => (
    <Fragment key={i}>
      {line(<>{before}{marked ? <span data-mark style={MARKS[mark.style]}>{marked}</span> : null}{after}</>, lines[i])}
    </Fragment>
  ));
}

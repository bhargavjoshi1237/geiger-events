"use client";

import React from "react";

const MOST = 6;

// What is different, grouped by the setting it belongs to.
export function ChangesList({ changes }) {
  return (
    <dl className="divide-y divide-border">
      {changes.map(({ label, lines }) => (
        <div key={label} className="grid gap-1 py-2.5 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4">
          <dt className="text-sm text-text-secondary">{label}</dt>
          <dd className="space-y-0.5 break-words text-sm text-foreground">
            {lines.slice(0, MOST).map((line) => <p key={line}>{line}</p>)}
            {lines.length > MOST ? <p className="text-text-secondary">and {lines.length - MOST} more</p> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

"use client";

import React, { useState } from "react";

import { Input } from "@geiger/ui";

// A box that saves when you leave it or press Enter; Escape puts back what was there. `onType` follows the typing, then gets null.
export function SavedInput({ value, onSave, onType, ...props }) {
  const saved = String(value ?? "");
  const [draft, setDraft] = useState(null);

  const finish = (save) => {
    if (draft === null) return;
    setDraft(null);
    onType?.(null);
    if (save && draft !== saved) onSave(draft);
  };

  return (
    <Input
      {...props}
      value={draft ?? saved}
      onChange={(e) => {
        setDraft(e.target.value);
        onType?.(e.target.value);
      }}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter") finish(true);
        else if (e.key === "Escape") finish(false);
      }}
    />
  );
}
SavedInput.takesFieldId = true;

export function NumberInput({ className = "tabular-nums", ...props }) {
  return <SavedInput type="number" min={0} inputMode="numeric" className={className} {...props} />;
}
NumberInput.takesFieldId = true;

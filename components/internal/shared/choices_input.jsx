"use client";

import React, { useState } from "react";
import { Textarea } from "@geiger/ui/textarea";

import { parseChoices } from "@/lib/forms/fields";

// The choices of a dropdown question, one per line. What is typed stays as typed; blank lines and repeats are left out of `onChange`.
export function ChoicesInput({ value, onChange, rows = 4, placeholder = "Small\nMedium\nLarge", ...props }) {
  const [text, setText] = useState(() => (Array.isArray(value) ? value : []).join("\n"));
  return (
    <Textarea
      rows={rows}
      value={text}
      placeholder={placeholder}
      onChange={(e) => {
        setText(e.target.value);
        onChange(parseChoices(e.target.value));
      }}
      {...props}
    />
  );
}

export default ChoicesInput;

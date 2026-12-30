"use client";

import { useState } from "react";

// The value, or the last one there was: a dialog keeps showing what it had while it closes.
export function useLast(value) {
  const [last, setLast] = useState(value);
  if (value && value !== last) setLast(value);
  return value || last;
}

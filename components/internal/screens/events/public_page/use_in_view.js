"use client";

import { useEffect, useRef, useState } from "react";

// Reveal state for scroll-in motion: "idle" (rendered as-is, e.g. SSR or no observer), "pending" (waiting off-screen), "shown".
export function useReveal({ threshold = 0.15 } = {}) {
  const ref = useRef(null);
  const [state, setState] = useState("idle");

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return undefined;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return undefined;
    // Already on screen at mount: animate straight away instead of hiding first.
    const rect = el.getBoundingClientRect();
    const visible = rect.top < window.innerHeight && rect.bottom > 0;
    setState(visible ? "shown" : "pending");
    if (visible) return undefined;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setState("shown");
        io.disconnect();
      },
      { threshold },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [threshold]);

  return [ref, state];
}

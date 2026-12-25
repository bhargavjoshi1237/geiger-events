"use client";

import { useMemo, useState, useSyncExternalStore } from "react";

import { eventLanguages, localizeEvent } from "@/lib/events/page_text";
import { eventWhen } from "@/lib/events/when";

const never = () => () => {};
const zoneOf = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "";
const linkedLanguage = () => new URLSearchParams(window.location.search).get("lang") || "";
const none = () => "";

// The event in the language the visitor reads it in, with its dates written out. `?lang=` links straight to one.
export function usePageLanguage(event, live) {
  const visitorZone = useSyncExternalStore(never, zoneOf, none);
  const linked = useSyncExternalStore(never, linkedLanguage, none);
  const [picked, setPicked] = useState("");
  const languages = useMemo(() => eventLanguages(event), [event]);
  const shown = useMemo(() => {
    const localized = localizeEvent(event, picked || (live ? linked : ""));
    return { ...localized, when: eventWhen(localized, { locale: localized.locale === "en-GB" ? "en-US" : localized.locale, visitorZone }) };
  }, [event, picked, linked, live, visitorZone]);

  const choose = (locale) => {
    setPicked(locale);
    if (!live) return;
    const url = new URL(window.location.href);
    url.searchParams.set("lang", locale);
    window.history.replaceState(null, "", url);
  };
  return { event: shown, languages, choose };
}

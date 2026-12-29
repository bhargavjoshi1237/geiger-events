"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { rebase, same } from "@/lib/events/rebase";
import { updateEventMeta } from "@/lib/supabase/events";

// The event editor provides this: it mirrors a saved key into its own copy of the event, so sibling sections see it.
export const EventSavedContext = createContext(null);

// Set where a section shares the screen with someone else's changes. `stored()` reads the event as it is saved now, `onEdits(1)` and `onEdits(-1)` count values typed but not saved, and `paused` holds a section still while one of its dialogs is open.
export const SharedEditingContext = createContext(null);

// Tells the screen around a section that it holds typed values nobody has saved.
export function useReportEdits(typing) {
  const onEdits = useContext(SharedEditingContext)?.onEdits;
  useEffect(() => {
    if (!typing || !onEdits) return undefined;
    onEdits(1);
    return () => onEdits(-1);
  }, [typing, onEdits]);
}

export function useEventConfig(event, key, fallback, onPatch) {
  const onSaved = useContext(EventSavedContext);
  const shared = useContext(SharedEditingContext);
  const [value, setValue] = useState(event?.[key] ?? fallback);
  const [saving, setSaving] = useState(false);
  // What `value` started from: the difference between the two is what the person typed.
  const [base, setBase] = useState(value);
  const [seen, setSeen] = useState({ id: event?.id, stored: event?.[key] });

  if (event?.id !== seen.id) {
    setSeen({ id: event?.id, stored: event?.[key] });
    setValue(event?.[key] ?? fallback);
    setBase(event?.[key] ?? fallback);
  } else if (!shared?.paused && event?.[key] !== seen.stored) {
    setSeen({ id: event?.id, stored: event?.[key] });
    const stored = event?.[key] ?? fallback;
    if (!same(stored, base)) {
      setValue(rebase(base, value, stored));
      setBase(stored);
    }
  }

  const typing = useMemo(() => !same(value, base), [value, base]);
  useReportEdits(typing);

  const save = async (next, opts = {}) => {
    const typed = next === undefined ? value : next;
    setValue(typed);
    setSaving(true);
    const stored = shared ? (await shared.stored())?.[key] : undefined;
    const payload = stored === undefined ? typed : rebase(base, typed, stored);
    const res = await updateEventMeta(event?.id, { [key]: payload });
    setSaving(false);
    if (res === false) {
      toast.error(opts.errorMsg || "Couldn't save to the server.");
      return false;
    }
    setBase(payload);
    // Anything typed while this was saving stays on top of it.
    setValue((now) => (now === typed ? payload : rebase(typed, now, payload)));
    onPatch?.({ [key]: payload });
    onSaved?.({ [key]: payload });
    if (opts.successMsg) toast.success(opts.successMsg);
    return true;
  };

  return [value, setValue, save, saving];
}

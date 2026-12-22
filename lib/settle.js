import { toast } from "sonner";

// Settles an optimistic change: claims success only once the server accepts the write, and undoes it when the server refuses.
// Creates and updates in lib/supabase return `null` when they fail; deletes return `false`. Both count as refused.
export async function settle(write, { success, error, undo, onSaved }) {
  let result;
  try {
    result = await write;
  } catch (e) {
    console.error("[settle]", e);
    result = false;
  }
  if (result === false || result === null) {
    undo?.();
    toast.error(error);
    return false;
  }
  if (success) toast.success(success);
  if (result) onSaved?.(result);
  return true;
}

// Puts a removed row back where it was, unless a refresh already returned it.
export function putBack(list, item, index) {
  if (list.some((x) => x.id === item.id)) return list;
  const next = [...list];
  next.splice(index < 0 ? 0 : index, 0, item);
  return next;
}

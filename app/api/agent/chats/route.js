import { listChats, manageChat } from "@/lib/agent/chats";
import { withControl } from "@/lib/control/http";
import { readJson } from "@/lib/control/scope";

// GET ?eventId=: the person's chats about an event.
export async function GET(request) {
  return withControl(request, async (ctx) => listChats(ctx, new URL(request.url).searchParams.get("eventId")));
}

// POST { eventId, sessionId, action: rename | pin | rate | copy | delete, title?, pinned?, position?, rating? }
export async function POST(request) {
  return withControl(request, async (ctx) => manageChat(ctx, await readJson(request)));
}

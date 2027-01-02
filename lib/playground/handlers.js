// Everything the playground swaps into the data layer while it is mounted (see
// ./mode.js and ./use_playground_mode.js).
//
// TEMPLATE: add stand-ins for any data-layer primitive that doesn't go through
// createClient() (upload helpers, signed-URL helpers, server-action wrappers),
// and the fetch routes for the app's own /api/* calls in ./api_routes.js.

import { createMemoryClient } from "./memory_client.js";
import { checkinHandlers } from "./checkin.js";
import { getPlaygroundDb, PLAYGROUND_USER } from "./db.js";
import { reportHandlers } from "./reports.js";

// One client for the whole session, so every createClient() call shares state.
let client = null;

function createPlaygroundClient() {
  client ??= createMemoryClient({
    getDb: getPlaygroundDb,
    user: PLAYGROUND_USER,
    fkTables: {
      // owner_id: "profiles",
    },
    childFks: {
      // "galleries.gallery_items": "gallery_id",
    },
    rpc: {
      // The topbar bell (@geiger/notify) on an empty inbox: nothing unread, nothing to mark.
      unread_counts: () => ({ total: 0, unseen: 0, apps: {}, categories: {} }),
      mark_all_read: () => 0,
      // Counts the playground has no history for.
      message_stats: () => [],
      message_reasons: () => [],
      message_totals: () => [],
      sequence_stats: () => [],
      community_counts: () => [],
      link_stats: () => [],
      ad_totals: () => [],
      session_figures: () => [],
      partner_figures: () => [],
      paper_scores: () => [],
      room_figures: () => [],
      room_stats: () => [],
      affiliate_balances: () => [],
      affiliate_link_figures: () => [],
      ...reportHandlers,
      ...checkinHandlers,
    },
    hooks: {},
  });
  return client;
}

export const playgroundHandlers = {
  createClient: createPlaygroundClient,
};

// Routes for interceptFetch (see ./intercept_fetch.js); null when the app has
// no /api/* calls to fake.
export const playgroundRoutes = null;

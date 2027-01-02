import { createHmac } from "node:crypto";

import { pageSecret } from "@/lib/events/page_access/cookie";

// The limit counter keeps its key for a day, so it gets a keyed code of the address and never the address.
export const limitKey = (purpose, ip) => `${purpose}:${createHmac("sha256", pageSecret()).update(`${new Date().toISOString().slice(0, 10)}|${ip}`).digest("hex").slice(0, 24)}`;

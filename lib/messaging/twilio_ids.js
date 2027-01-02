// The shapes of Twilio's ids, kept apart from the client so the browser can check them too.
export const ACCOUNT_SID = /^AC[0-9a-f]{32}$/i;
export const TEMPLATE_SID = /^HX[0-9a-f]{32}$/i;
export const SERVICE_SID = /^MG[0-9a-f]{32}$/i;

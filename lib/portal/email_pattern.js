// Exact, case-insensitive email match for .ilike(): escapes LIKE wildcards ("_" is common in addresses) and PostgREST's "*" alias for "%".
export const emailPattern = (email) => String(email || "").trim().replace(/[\\%_*]/g, "\\$&");

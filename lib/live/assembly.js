// The project's own AssemblyAI account: captions from a media file. AssemblyAI bills the customer directly.
// https://www.assemblyai.com/docs/api-reference/transcripts/submit

const HOSTS = { us: "https://api.assemblyai.com", eu: "https://api.eu.assemblyai.com" };
const TIMEOUT_MS = 15_000;

async function call({ key, region }, path, { body, asText = false, fetcher = fetch } = {}) {
  let res;
  try {
    res = await fetcher(`${HOSTS[region] || HOSTS.us}/v2/${path}`, {
      method: body ? "POST" : "GET", headers: { authorization: key, ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), redirect: "error", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return { ok: false, retry: true, error: "AssemblyAI didn't answer." };
  }
  if (res.ok) return { ok: true, data: asText ? await res.text() : await res.json().catch(() => ({})) };
  const said = await res.json().catch(() => ({}));
  return { ok: false, denied: res.status === 401, retry: res.status === 429 || res.status >= 500, error: res.status === 401 ? "AssemblyAI didn't accept the API key." : String(said.error || `AssemblyAI answered ${res.status}.`).slice(0, 300) };
}

export const checkKey = (account, options) => call(account, "transcript?limit=1", options);
export const startTranscript = (account, { url, language }, options) => call(account, "transcript", { ...options, body: { audio_url: url, ...(language ? { language_code: language } : {}) } });
export const readTranscript = (account, id, options) => call(account, `transcript/${encodeURIComponent(id)}`, options);
export const readVtt = (account, id, options) => call(account, `transcript/${encodeURIComponent(id)}/vtt`, { ...options, asText: true });

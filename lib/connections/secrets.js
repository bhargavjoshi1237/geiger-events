import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

// Credentials for a customer's own outside accounts, encrypted with AES-256-GCM under GEIGER_SECRETS_KEY (32 bytes, base64 or hex).
// Envelope "v1.<key id>.<iv>.<tag>.<ciphertext>", bound to its project and connection, so one project's row is useless in another.
// To change the key: set the new GEIGER_SECRETS_KEY and list the old one in GEIGER_SECRETS_KEY_PREVIOUS. Same scheme as geiger-property.

const ALG = "aes-256-gcm";

export function parseKey(text) {
  const raw = String(text || "").trim();
  if (!raw) return null;
  const buf = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  return buf.length === 32 ? buf : null;
}

const keyIdOf = (key) => createHash("sha256").update(key).digest("hex").slice(0, 8);

function keyring(env) {
  const current = parseKey(env.GEIGER_SECRETS_KEY);
  const previous = String(env.GEIGER_SECRETS_KEY_PREVIOUS || "").split(",").map(parseKey).filter(Boolean);
  return { current, all: [current, ...previous].filter(Boolean) };
}

export const isSecretsConfigured = (env = process.env) => Boolean(keyring(env).current);

const aad = ({ projectId, kind }) => Buffer.from(`events:${projectId}:${kind}`);

export function sealSecret(value, scope, env = process.env) {
  const { current } = keyring(env);
  if (!current) throw new Error("GEIGER_SECRETS_KEY isn't set (32 bytes, base64 or hex).");
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALG, current, iv);
  cipher.setAAD(aad(scope));
  const body = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return ["v1", keyIdOf(current), iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

export function openSecret(envelope, scope, env = process.env) {
  const [version, kid, iv, tag, body] = String(envelope || "").split(".");
  if (version !== "v1" || !body) throw new Error("Not a secret envelope.");
  const key = keyring(env).all.find((k) => keyIdOf(k) === kid);
  if (!key) throw new Error("This secret was encrypted with a key that isn't configured.");
  const decipher = createDecipheriv(ALG, key, Buffer.from(iv, "base64url"));
  decipher.setAAD(aad(scope));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8"));
}

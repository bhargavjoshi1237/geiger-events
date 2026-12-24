import { createHash, createSign } from "node:crypto";

import { children, integer, NULL, octets, oid, seq, set, tlv, utcTime } from "./der.js";

const SHA256 = seq(oid("2.16.840.1.101.3.4.2.1"), NULL);
const RSA = seq(oid("1.2.840.113549.1.1.1"), NULL);
const DATA = oid("1.2.840.113549.1.7.1");
const SIGNED_DATA = oid("1.2.840.113549.1.7.2");
const CONTENT_TYPE = oid("1.2.840.113549.1.9.3");
const MESSAGE_DIGEST = oid("1.2.840.113549.1.9.4");
const SIGNING_TIME = oid("1.2.840.113549.1.9.5");

// Issuer and serial number out of a certificate, as they are written in it.
export function certificateId(der) {
  const parts = children(children(der)[0].raw);
  const first = parts[0].tag === 0xa0 ? 1 : 0;
  return seq(parts[first + 2].raw, parts[first].raw);
}

// A detached PKCS#7 signature over `content`, with an RSA key. `certificates` are DER: the signer's first, then the ones above it.
export function signDetached(content, { key, certificates, now = new Date() }) {
  const attributes = [
    seq(CONTENT_TYPE, set(DATA)),
    seq(SIGNING_TIME, set(utcTime(now))),
    seq(MESSAGE_DIGEST, set(octets(createHash("sha256").update(content).digest()))),
  ];
  const signed = set(...attributes);
  const signature = createSign("sha256").update(signed).sign(key);
  // Inside the signer's block the same set carries the tag [0].
  const tagged = Buffer.concat([Buffer.from([0xa0]), signed.subarray(1)]);
  const signer = seq(integer(1), certificateId(certificates[0]), SHA256, tagged, RSA, octets(signature));
  return seq(SIGNED_DATA, tlv(0xa0, seq(integer(1), set(SHA256), seq(DATA), tlv(0xa0, ...certificates), set(signer))));
}

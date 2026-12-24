// The few pieces of DER that an Apple Wallet signature needs. Pure.

const length = (n) => {
  if (n < 0x80) return Buffer.from([n]);
  const bytes = [];
  for (let v = n; v > 0; v = Math.floor(v / 256)) bytes.unshift(v & 0xff);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
};

export const tlv = (tag, ...parts) => {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([tag]), length(body.length), body]);
};

export const seq = (...parts) => tlv(0x30, ...parts);
export const set = (...parts) => tlv(0x31, ...[...parts].sort(Buffer.compare));
export const integer = (n) => tlv(0x02, Buffer.from([n]));
export const octets = (bytes) => tlv(0x04, bytes);
export const NULL = Buffer.from([0x05, 0x00]);

export function oid(text) {
  const [a, b, ...rest] = text.split(".").map(Number);
  const out = [a * 40 + b];
  for (const arc of rest) {
    const chunk = [arc & 0x7f];
    for (let v = arc >>> 7; v > 0; v >>>= 7) chunk.unshift((v & 0x7f) | 0x80);
    out.push(...chunk);
  }
  return tlv(0x06, Buffer.from(out));
}

// "261224093000Z"; signing times from 2050 on need another type, which isn't needed here.
export const utcTime = (date) => tlv(0x17, Buffer.from(`${date.toISOString().replace(/[-:T]/g, "").slice(2, 14)}Z`));

// One element starting at `at`: { tag, start, end, raw }, where start..end is its content.
export function read(bytes, at = 0) {
  let size = bytes[at + 1];
  let start = at + 2;
  if (size & 0x80) {
    const count = size & 0x7f;
    size = 0;
    for (let i = 0; i < count; i += 1) size = size * 256 + bytes[start + i];
    start += count;
  }
  const end = start + size;
  if (end > bytes.length) throw new Error("Bad DER.");
  return { tag: bytes[at], start, end, raw: bytes.subarray(at, end) };
}

export function children(bytes) {
  const outer = read(bytes);
  const out = [];
  for (let at = outer.start; at < outer.end; ) {
    const item = read(bytes, at);
    out.push(item);
    at = item.end;
  }
  return out;
}

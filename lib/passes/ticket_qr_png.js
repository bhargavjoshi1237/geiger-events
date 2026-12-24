// Server-only: a ticket's or guest's code as a PNG, in the look the project chose under QR Tickets.

import { readFile } from "node:fs/promises";
import path from "node:path";
import QRCode from "qrcode";
import sharp from "sharp";

import { logoEligible, qrErrorCorrection } from "./qr_core";

const QR_PX = 480;

let logoSvgPromise = null;
function logoSvgBuffer() {
  if (!logoSvgPromise) {
    logoSvgPromise = readFile(path.join(process.cwd(), "public", "logo1.svg")).catch((e) => {
      console.error("[ticket_qr_png] logo read failed", e);
      return null;
    });
  }
  return logoSvgPromise;
}

async function withLogo(qrBuffer, dark) {
  const logoSvg = await logoSvgBuffer();
  if (!logoSvg) return qrBuffer;

  const plate = Math.round(QR_PX * 0.24);
  const at = Math.round((QR_PX - plate) / 2);
  const logoSize = Math.round(plate * 0.68);
  const logoAt = Math.round((QR_PX - logoSize) / 2);
  const plateSvg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${plate}" height="${plate}">` +
      `<rect width="100%" height="100%" rx="${Math.round(plate * 0.15)}" fill="${dark}"/></svg>`,
  );
  const [plateBuf, logoBuf] = await Promise.all([
    sharp(plateSvg).png().toBuffer(),
    sharp(logoSvg)
      .resize(logoSize, logoSize, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer(),
  ]);
  return sharp(qrBuffer)
    .composite([
      { input: plateBuf, left: at, top: at },
      { input: logoBuf, left: logoAt, top: logoAt },
    ])
    .png()
    .toBuffer();
}

// `look` comes from getQrTicketsConfig, which has already checked the color.
export async function ticketQrPng(payload, look) {
  const ec = qrErrorCorrection(look.errorCorrection);
  const dark = look.brandColor || "#111111";
  const qrBuffer = await QRCode.toBuffer(payload, { type: "png", errorCorrectionLevel: ec, margin: 2, width: QR_PX, color: { dark, light: "#ffffff" } });
  if (!look.showLogo || !logoEligible(ec)) return qrBuffer;
  try {
    return await withLogo(qrBuffer, dark);
  } catch (e) {
    // A code without its logo still opens the door.
    console.error("[ticket_qr_png] logo", e);
    return qrBuffer;
  }
}

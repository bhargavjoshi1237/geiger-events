import { X509Certificate } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

import { signDetached } from "@/lib/passes/wallet/cms";
import { applePass, googleSaveUrl, manifestOf, walletTicket } from "@/lib/passes/wallet/content";
import { zipStore } from "@/lib/passes/zip";

// Keys pasted into an environment variable often have their line breaks written as \n.
const pem = (value) => String(value || "").replace(/\\n/g, "\n").trim();

function appleConfig() {
  const config = {
    passTypeId: process.env.APPLE_WALLET_PASS_TYPE_ID,
    teamId: process.env.APPLE_WALLET_TEAM_ID,
    certificate: pem(process.env.APPLE_WALLET_CERTIFICATE),
    key: pem(process.env.APPLE_WALLET_PRIVATE_KEY),
    wwdr: pem(process.env.APPLE_WALLET_WWDR_CERTIFICATE),
  };
  return Object.values(config).every(Boolean) ? config : null;
}

function googleConfig() {
  const config = {
    issuerId: process.env.GOOGLE_WALLET_ISSUER_ID,
    email: process.env.GOOGLE_WALLET_SERVICE_ACCOUNT_EMAIL,
    key: pem(process.env.GOOGLE_WALLET_PRIVATE_KEY),
  };
  return Object.values(config).every(Boolean) ? config : null;
}

// Which wallets this deployment can make passes for. Each needs its own account and keys.
export const walletsConnected = () => ({ apple: Boolean(appleConfig()), google: Boolean(googleConfig()) });

async function icons() {
  const svg = await readFile(path.join(process.cwd(), "public", "logo1.svg"));
  const png = (size) => sharp(svg).resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const sizes = [["icon.png", 29], ["icon@2x.png", 58], ["icon@3x.png", 87]];
  return Promise.all(sizes.map(async ([name, size]) => ({ name, data: await png(size) })));
}

// The .pkpass file for an order, or null while Apple Wallet isn't connected.
export async function appleWalletFile(order) {
  const config = appleConfig();
  if (!config) return null;
  const files = [{ name: "pass.json", data: Buffer.from(JSON.stringify(applePass(walletTicket(order), config))) }, ...(await icons())];
  const manifest = Buffer.from(JSON.stringify(manifestOf(files)));
  const signature = signDetached(manifest, { key: config.key, certificates: [config.certificate, config.wwdr].map((c) => new X509Certificate(c).raw) });
  return zipStore([...files, { name: "manifest.json", data: manifest }, { name: "signature", data: signature }]);
}

// The link that saves an order to Google Wallet, or null while it isn't connected.
export function googleWalletUrl(order) {
  const config = googleConfig();
  return config ? googleSaveUrl(walletTicket(order), config) : null;
}

import { colorProblem } from "../checkin/qr_color.js";

// How a project's ticket codes look, from its stored QR Tickets settings. Pure.
// The phone app and older versions could save any text as the color; one that isn't a color, or is too light to scan, prints black.
export function qrLook(stored) {
  const saved = stored && typeof stored === "object" ? stored : {};
  const color = typeof saved.brandColor === "string" ? saved.brandColor.trim() : "";
  return {
    errorCorrection: saved.errorCorrection || "M",
    showLogo: saved.showLogo !== false,
    brandColor: colorProblem(color) ? "" : color,
  };
}

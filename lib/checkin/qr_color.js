// A ticket's code is printed on white, so its colour has to be dark enough for a scanner. Blank means black.
const HEX = /^#[0-9a-f]{6}$/i;

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function colorProblem(value) {
  if (!value) return "";
  if (!HEX.test(value)) return "Write the color as # and six letters or numbers, such as #1D4ED8.";
  return 1.05 / (luminance(value) + 0.05) < 4 ? "Too light to scan on white. Pick a darker color." : "";
}

// Claude charges for a picture by its width and height, not by how heavy the file is. So a large one is made smaller before it goes up, and its quality is left alone.

// Small print on a poster and text in a phone screenshot stay readable at this size, for up to 70% fewer credits.
const LONGEST = 1568;
const KEEPS_ITS_TYPE = ["image/jpeg", "image/webp"];

export function fitted(width, height, longest = LONGEST) {
  const scale = Math.min(1, longest / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

// Anything that is small enough, isn't a picture or can't be opened here goes up as it is.
export async function smaller(file) {
  if (!file.type.startsWith("image/")) return file;
  try {
    const picture = await createImageBitmap(file);
    const size = fitted(picture.width, picture.height);
    if (size.width === picture.width && size.height === picture.height) return file;
    const canvas = Object.assign(document.createElement("canvas"), size);
    const context = canvas.getContext("2d");
    context.imageSmoothingQuality = "high";
    context.drawImage(picture, 0, 0, size.width, size.height);
    picture.close();
    const type = KEEPS_ITS_TYPE.includes(file.type) ? file.type : "image/png";
    return (await new Promise((done) => canvas.toBlob(done, type, 0.92))) ?? file;
  } catch {
    return file;
  }
}

import sharp from "sharp";

const DATA_IMAGE_PATTERN = /^data:image\/(?:jpeg|png|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/;

export async function createProductThumbnail(image: string): Promise<string> {
  const match = DATA_IMAGE_PATTERN.exec(image);
  if (!match) return image;
  const thumbnail = await sharp(Buffer.from(match[1]!, "base64"))
    .rotate()
    .resize(360, 360, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 65 })
    .toBuffer();
  return `data:image/jpeg;base64,${thumbnail.toString("base64")}`;
}

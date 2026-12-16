import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { createProductThumbnail } from "./shopImages.js";

describe("product thumbnails", () => {
  it("creates a small, correctly oriented JPEG thumbnail from stored image data", async () => {
    const image = await sharp({
      create: { width: 1200, height: 900, channels: 3, background: "#63806b" },
    }).png().toBuffer();

    const thumbnailUrl = await createProductThumbnail(`data:image/png;base64,${image.toString("base64")}`);
    const thumbnail = Buffer.from(thumbnailUrl.slice(thumbnailUrl.indexOf(",") + 1), "base64");
    const metadata = await sharp(thumbnail).metadata();

    expect(thumbnailUrl).toMatch(/^data:image\/jpeg;base64,/);
    expect(metadata.width).toBe(360);
    expect(metadata.height).toBe(270);
    expect(thumbnail.length).toBeLessThan(image.length);
  });

  it("leaves externally hosted image URLs unchanged", async () => {
    const url = "https://cdn.example.com/product.jpg";
    await expect(createProductThumbnail(url)).resolves.toBe(url);
  });
});

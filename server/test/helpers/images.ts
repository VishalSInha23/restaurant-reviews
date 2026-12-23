import sharp from 'sharp';

export interface MakeImageOptions {
  width?: number;
  height?: number;
  withExif?: boolean;
}

// Builds the fixtures with sharp itself so tests do not need binary assets checked in.
export async function makeJpeg(options: MakeImageOptions = {}): Promise<Buffer> {
  const { width = 100, height = 100, withExif = false } = options;
  const image = sharp({
    create: { width, height, channels: 3, background: { r: 200, g: 120, b: 60 } },
  });
  const withMetadata = withExif ? image.withExif({ IFD0: { Copyright: 'test' } }) : image;
  return withMetadata.jpeg({ quality: 90 }).toBuffer();
}

export async function makePng(options: MakeImageOptions = {}): Promise<Buffer> {
  const { width = 100, height = 100 } = options;
  return sharp({
    create: { width, height, channels: 3, background: { r: 10, g: 180, b: 90 } },
  })
    .png()
    .toBuffer();
}

export async function makeWebp(options: MakeImageOptions = {}): Promise<Buffer> {
  const { width = 100, height = 100 } = options;
  return sharp({
    create: { width, height, channels: 3, background: { r: 40, g: 90, b: 220 } },
  })
    .webp()
    .toBuffer();
}

// 8000 x 6000 = 48 megapixels, above IMAGE.maxInputPixels. Solid colour keeps it ~150 KB.
export async function makeHugePng(): Promise<Buffer> {
  return sharp({
    create: { width: 8000, height: 6000, channels: 3, background: { r: 0, g: 0, b: 0 } },
  })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

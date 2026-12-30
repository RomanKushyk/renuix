import { EanSchema } from '@renuix/core';

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** What is in a picture: a product's code in core's one form, or one that is not a product's. */
export type Seen =
  { readonly code: string; readonly corners: readonly Point[] } | { readonly code?: undefined };

export interface Reader {
  /** Undefined when there is no code in it. */
  readFrame(frame: ImageData): Promise<Seen | undefined>;
  readVideo(video: HTMLVideoElement): Promise<Seen | undefined>;
}

const PRODUCT = ['EAN13', 'EAN8', 'UPCA', 'UPCE'] as const;
/** Looked for only to say that they are not a product's: a link, a parcel's label. */
const OTHER = ['QRCode', 'Code128', 'Code39', 'ITF', 'DataMatrix'] as const;

let loading: Promise<Reader> | undefined;

/** Asked for when the camera is opened and not before, for it is large. One that failed is asked for
 *  anew [Web stack]. */
export const loadReader = () =>
  (loading ??= load().catch((error: unknown) => {
    loading = undefined;
    throw error;
  }));

async function load(): Promise<Reader> {
  const [{ prepareZXingModule, readBarcodes }, { default: wasm }] = await Promise.all([
    import('zxing-wasm/reader'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ]);
  // Its own address is another host's. Never equal to the last ones, or a failure would be kept.
  await prepareZXingModule({
    overrides: { locateFile: () => wasm },
    equalityFn: () => false,
    fireImmediately: true,
  });
  async function readFrame(frame: ImageData): Promise<Seen | undefined> {
    const found = await readBarcodes(frame, { formats: [...PRODUCT, ...OTHER] });
    for (const { format, text, position } of found) {
      const code = PRODUCT.some((one) => one === format) && EanSchema.safeParse(text).data;
      if (!code) continue;
      const { topLeft, topRight, bottomRight, bottomLeft } = position;
      return { code, corners: [topLeft, topRight, bottomRight, bottomLeft] };
    }
    return found.length > 0 ? {} : undefined;
  }
  let context: CanvasRenderingContext2D | undefined;
  return {
    readFrame,
    async readVideo(video) {
      const { videoWidth: width, videoHeight: height } = video;
      // On, and with no picture yet.
      if (width === 0) return undefined;
      context ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
      // It changes when a phone is turned.
      Object.assign(context.canvas, { width, height });
      context.drawImage(video, 0, 0);
      return readFrame(context.getImageData(0, 0, width, height));
    },
  };
}

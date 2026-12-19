import sharp from "sharp";
import {
  LicenseManager,
  CaptureVisionRouter,
  EnumPresetTemplate,
} from "dynamsoft-capture-vision-for-node";

// The production server has little free RAM: no image cache, one thread
sharp.cache(false);
sharp.concurrency(1);

// Longest side of a preprocessed image, larger originals are scaled down to it
const MAX_PROCESSED_SIDE = 3000;

// Tried in order, only when the original image cannot be read
const PREPROCESS_STEPS = [
  { scale: 2, apply: (image) => image.normalise().sharpen({ sigma: 1.5 }) },
  { scale: 3, apply: (image) => image.sharpen({ sigma: 2 }) },
  { scale: 2, apply: (image) => image },
];

let licenseReady = false;

// A bad license must not stop the whole server from starting
export const initQrLicense = (license) => {
  try {
    LicenseManager.initLicense(license);
    licenseReady = true;
  } catch (error) {
    licenseReady = false;
    console.error("Dynamsoft license error, QR reader disabled:", error.message);
  }
  return licenseReady;
};

// CCCD QR format: card_id|old_id|full_name|birthday|gender|address|issued_date
const isCccdText = (text) => {
  const fields = (text || "").split("|");
  return fields.length >= 7 && /^\d{12}$/.test(fields[0]);
};

// An image may contain other barcodes, so do not rely on the first item
export const pickCccdText = (items) =>
  (items || []).find((item) => isCccdText(item.text))?.text ?? null;

const capture = async (buffer) => {
  // The SDK transfers the buffer to its worker, so always hand over a copy
  const copy = Buffer.from(new Uint8Array(buffer).buffer);
  const result = await CaptureVisionRouter.captureAsync(
    copy,
    EnumPresetTemplate.PT_READ_BARCODES_READ_RATE_FIRST
  );
  return pickCccdText(result.barcodeResultItems);
};

const preprocess = async (buffer, { scale, apply }) => {
  const { width, height } = await sharp(buffer).metadata();
  const longestSide = Math.max(width, height);
  const target = Math.min(longestSide * scale, MAX_PROCESSED_SIDE);

  const resized = sharp(buffer)
    .rotate()
    .greyscale()
    .resize({ width: target, height: target, fit: "inside", kernel: "cubic" });
  return apply(resized).png({ compressionLevel: 1 }).toBuffer();
};

const readQr = async (buffer) => {
  try {
    const text = await capture(buffer);
    if (text) return text;

    for (const step of PREPROCESS_STEPS) {
      const processedText = await capture(await preprocess(buffer, step));
      if (processedText) return processedText;
    }
  } catch (error) {
    console.error("Read CCCD QR error:", error.message);
  }
  return null;
};

let queue = Promise.resolve();

// Returns the CCCD QR text, or null when it cannot be read.
// Images are read one at a time across all requests to limit memory usage.
export const readCccdQr = (buffer) => {
  if (!licenseReady) return Promise.resolve(null);

  // readQr never rejects, so one bad image cannot block the queue
  const result = queue.then(() => readQr(buffer));
  queue = result;
  return result;
};

// QR codes read on the phone (jsQR, loaded only when one is read): from a picture, or from a frame of the camera

// pictures are scaled down to this, a code still fills enough of them
const MAX_SIDE = 1600;

function pixels(source: CanvasImageSource, width: number, height: number): ImageData | null {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx || !canvas.width || !canvas.height) return null;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

async function decode(data: ImageData | null): Promise<string | null> {
  if (!data) return null;
  const jsQR = (await import('jsqr')).default;
  return jsQR(data.data, data.width, data.height)?.data ?? null;
}

// the text of the code in a picture, null without one
export async function readQrPicture(file: Blob): Promise<string | null> {
  const bitmap = await createImageBitmap(file);
  try {
    return await decode(pixels(bitmap, bitmap.width, bitmap.height));
  } finally {
    bitmap.close();
  }
}

// the text of a code in the camera's current frame
export const readQrFrame = (video: HTMLVideoElement) => decode(video.videoWidth ? pixels(video, video.videoWidth, video.videoHeight) : null);

// a camera to scan with: only in a secure page that may ask for one and on a device that has one
export async function hasCamera(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || !window.isSecureContext) return false;
  const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  return devices.some((d) => d.kind === 'videoinput');
}

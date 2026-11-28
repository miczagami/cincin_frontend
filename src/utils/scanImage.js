// A larger image gives the vision model no extra accuracy, so a label photo is shrunk to this
// long edge before upload. That roughly halves the vision cost and keeps uploads small on mobile data.
export const SCAN_IMAGE_MAX_EDGE = 1568;
const JPEG_QUALITY = 0.85;

/**
 * Prepare a label photo for upload: shrink it so its long edge is at most SCAN_IMAGE_MAX_EDGE
 * (a smaller photo keeps its size), and re-encode it as a JPEG. Re-encoding drops the photo's
 * EXIF metadata, GPS location included. The browser applies the EXIF orientation when it
 * decodes the photo, so the label stays upright.
 */
export async function prepareScanImage(file) {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, SCAN_IMAGE_MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not read the photo'))), 'image/jpeg', JPEG_QUALITY);
    });
    return new File([blob], 'label.jpg', { type: blob.type });
  } finally {
    bitmap.close();
  }
}

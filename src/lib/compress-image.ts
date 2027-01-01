"use client";

/** Photos aim for this size. Storage refuses booking photos over MAX_STORED_PHOTO. */
export const TARGET_BYTES = 500 * 1024;
export const MAX_STORED_PHOTO = 1024 * 1024;
/** Phones take big photos. They are made smaller before they are sent. */
export const MAX_PICKED_PHOTO = 30 * 1024 * 1024;

/** An ID has to stay easy to read. */
export const DOCUMENT_PHOTO = { maxSide: 2200, target: MAX_STORED_PHOTO };

type Options = { maxSide?: number; target?: number };

async function decode(f: Blob): Promise<{ img: CanvasImageSource; w: number; h: number; done: () => void }> {
  try {
    const b = await createImageBitmap(f, { imageOrientation: "from-image" });
    return { img: b, w: b.width, h: b.height, done: () => b.close() };
  } catch {
    // Safari opens HEIC and some large photos only this way.
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch (e) {
      URL.revokeObjectURL(url);
      throw e;
    }
    return { img, w: img.naturalWidth, h: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
  }
}

/**
 * Makes a picture small enough to send: at most `maxSide` pixels, then lower
 * quality, then smaller still, until it fits `target`. Drawing it again also
 * drops hidden details such as where it was taken. A PDF, or a picture this
 * browser can't open, comes back as it was.
 */
export async function compressImage(file: File, { maxSide = 1600, target = TARGET_BYTES }: Options = {}): Promise<File> {
  if (!file.type.startsWith("image/")) return file;
  try {
    const { img, w, h, done } = await decode(file);
    try {
      let side = Math.min(maxSide, Math.max(w, h));
      let best: Blob | null = null;
      for (let round = 0; round < 5 && !(best && best.size <= target); round++, side = Math.round(side * 0.75)) {
        const k = side / Math.max(w, h);
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(w * k));
        c.height = Math.max(1, Math.round(h * k));
        const g = c.getContext("2d");
        if (!g) return file;
        g.fillStyle = "#fff"; // a see-through PNG would turn black
        g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        for (const quality of [0.82, 0.7, 0.58]) {
          const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/jpeg", quality));
          if (b && (!best || b.size < best.size)) best = b;
          if (best && best.size <= target) break;
        }
        c.width = c.height = 0; // phones keep the memory otherwise
      }
      return best ? new File([best], `${file.name.replace(/\.[^.]*$/, "") || "photo"}.jpg`, { type: "image/jpeg" }) : file;
    } finally {
      done();
    }
  } catch {
    return file;
  }
}

const LONGEST_SIDE = 1600;
const MOST_CHARACTERS = 5_500_000;

/** Reads an image and shrinks it to a size that can be kept with the graph. */
export async function readPicture(file: File): Promise<{ source: string; width: number; height: number }> {
  if (!file.type.startsWith("image/")) throw new Error("That file isn’t an image.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => {
      throw new Error("That image couldn’t be opened. It may be damaged, or of a kind this browser can’t show.");
    });
    // A drawing without a size of its own.
    const [w, h] = [image.naturalWidth || 800, image.naturalHeight || 600];
    for (const longest of [LONGEST_SIDE, 1000, 600]) {
      const scale = Math.min(1, longest / Math.max(w, h));
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
      canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
      const source = file.type === "image/jpeg" ? canvas.toDataURL("image/jpeg", 0.86) : canvas.toDataURL("image/webp", 0.9);
      if (source.length < MOST_CHARACTERS) return { source, width: w, height: h };
    }
    throw new Error("That image is too large to keep with the graph.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

const images = new Map<string, HTMLImageElement>();
/** The picture for a source, or null until it has loaded. */
export function imageOf(source: string, onLoad: () => void): HTMLImageElement | null {
  const before = images.get(source);
  if (before) return before.complete && before.naturalWidth > 0 ? before : null;
  if (images.size > 60) images.clear();
  const image = new Image();
  images.set(source, image);
  image.onload = onLoad;
  image.src = source;
  return null;
}

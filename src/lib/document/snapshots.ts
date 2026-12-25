import { cameraFor, staticSpace } from "@/lib/visualisation/figure-scenes";
import type { DrawSpace } from "@/lib/visualisation/worked";
import { labelItems } from "@/lib/space/flatten";
import type { SpaceView } from "@/lib/space/three-view";

/** Sharp enough to print. */
const PIXEL_RATIO = 3;

/**
 * Draws figures with depth as sharp pictures, using one hidden 3D view for all
 * of them. Without WebGL they are drawn flat instead, as on the page.
 */
export async function createSnapshots(): Promise<{ draw: DrawSpace; destroy(): void }> {
  const host = document.createElement("div");
  Object.assign(host.style, { position: "fixed", left: "-10000px", top: "0", width: "640px", height: "480px", visibility: "hidden" });
  host.setAttribute("aria-hidden", "true");
  document.body.append(host);
  let view: SpaceView | null = null;
  try {
    const { createSpaceView } = await import("@/lib/space/three-view");
    view = createSpaceView(host, { pixelRatio: PIXEL_RATIO, onLost: () => (view = null) });
  } catch {
    view = null;
  }
  return {
    draw: (figure, space, width, height, label) => {
      if (!view) return staticSpace(figure, space, width, height, label);
      const camera = cameraFor(figure, space, width, height);
      view.resize(width, height);
      view.setScene(space);
      view.setCamera(camera);
      const href = view.snapshot();
      return { width, height, label, items: [{ kind: "image", x: 0, y: 0, width, height, href }, ...labelItems(space, camera, width, height)] };
    },
    destroy: () => {
      view?.destroy();
      host.remove();
    },
  };
}

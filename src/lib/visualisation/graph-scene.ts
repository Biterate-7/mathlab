import { toLatex } from "@/lib/grapher/language/latex";
import { shadeOf } from "@/lib/grapher/project/colors";
import { isConcealed, type Graph } from "@/lib/grapher/project/model";
import { GraphStore } from "@/lib/grapher/project/store";
import type { Pen } from "@/lib/grapher/render/pen";
import { paintPlane } from "@/lib/grapher/render/plane";
import { ScenePen } from "@/lib/grapher/render/scene-pen";
import { layersOf, picturesOf, stepsOf } from "@/lib/grapher/runtime/layers";
import { Session } from "@/lib/grapher/runtime/session";
import type { Theme } from "@/lib/theme/theme";
import type { Scene, SceneItem } from "./scene";

export interface WorkedGraph {
  /** Null if this browser can't draw it, as with a 3D graph where there are no 3D graphics. */
  scene: Scene | null;
  /** The lines that are shown, in order. Those that only give a letter its value have no colour. */
  key: { latex: string; color: string | null; problem: string | null }[];
}

/** Sharp enough to print. */
const SHARPNESS = 3;

/**
 * A graph drawn once, for paper and for earlier versions of a page. It is the
 * graph itself that is opened, worked out and painted, exactly as it is on the
 * page, only onto white and with nothing to take hold of. On a dark page it
 * is drawn for that instead.
 */
export async function workOutGraph(content: Graph, width: number, height: number, theme: Theme = "light"): Promise<WorkedGraph> {
  const session = new Session(new GraphStore({ ...content, settings: { ...content.settings, theme } }));
  try {
    session.setSize({ width, height });
    await session.whenStill();
    const { graph } = session.store;
    const key = graph.items.flatMap((item): WorkedGraph["key"] => {
      if ((item.type !== "expression" && item.type !== "study") || isConcealed(graph.items, item)) return [];
      const statement = session.statement(item.id);
      const latex = item.type === "expression" ? item.latex : statement?.node ? toLatex(statement.node) : "";
      if (!latex.trim()) return [];
      const problem = statement?.problem?.message ?? session.failure(item.id);
      return [{ latex, color: problem || !statement || statement.plots.length === 0 ? null : shadeOf(item.color, theme), problem }];
    });
    const items = graph.settings.dimension === 3 ? await inSpace(session) : await onPlane(session);
    return { key, scene: items && { width, height, label: content.title || "Graph", items } };
  } finally {
    session.dispose();
  }
}

async function onPlane(session: Session): Promise<SceneItem[]> {
  const pictures = picturesOf(session);
  const loaded = new Map(await Promise.all([...new Set(pictures.map((p) => p.source))].map(async (source) => [source, await asPng(source)] as const)));
  const pen = new ScenePen((image) => [...loaded.values()].find((one) => one?.image === image)?.png ?? "");
  paintPlane(pen, {
    view: session.view, size: session.size, settings: session.shownSettings, steps: stepsOf(session),
    layers: layersOf(session), pictures, imageOf: (source) => loaded.get(source)?.image ?? null,
  });
  return pen.items;
}

/** A picture as a PNG, which is the kind that documents can hold. Null if it can't be shown. */
async function asPng(source: string): Promise<{ image: CanvasImageSource; png: string } | null> {
  if (typeof Image === "undefined") return null;
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [image.naturalWidth || 800, image.naturalHeight || 600];
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { image, png: canvas.toDataURL("image/png") };
  } catch (error) {
    console.error("A picture on a graph could not be read", error);
    return null;
  }
}

async function inSpace(session: Session): Promise<SceneItem[] | null> {
  if (typeof document === "undefined") return null;
  const { graph } = session.store;
  const { width, height } = session.size;
  try {
    const [{ SpacePainter }, { paintLabels }] = await Promise.all([import("@/lib/grapher/render/space-painter"), import("@/lib/grapher/render/space-labels")]);
    const painter = new SpacePainter(() => {}, SHARPNESS);
    try {
      painter.resize(session.size);
      painter.setScene(layersOf(session), graph.space, session.shownSettings);
      painter.render(graph.space);
      const pen = new ScenePen();
      paintLabels(pen as Pen, painter, session, graph.space);
      return [{ kind: "image", x: 0, y: 0, width, height, href: painter.canvas.toDataURL("image/png") }, ...pen.items];
    } finally {
      painter.dispose();
    }
  } catch (error) {
    console.error("A 3D graph could not be drawn", error);
    return null;
  }
}

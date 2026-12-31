"use client";

import { shadeOf, type Theme } from "@/lib/grapher/project/colors";
import type { Graph, SpaceView } from "@/lib/grapher/project/model";
import { UNTITLED_GRAPH } from "@/lib/grapher/project/model";
import { paintPlane, type Scene } from "@/lib/grapher/render/plane";
import { SvgPen, type Pen } from "@/lib/grapher/render/pen";
import type { SpacePainter } from "@/lib/grapher/render/space-painter";
import { layersOf, picturesOf } from "@/lib/grapher/runtime/layers";
import type { Session } from "@/lib/grapher/runtime/session";
import { imageOf } from "./pictures";
import { stepOf } from "./plane-view";
import { paintLabels } from "./space-view";

export type PainterRef = { painter: SpacePainter; view(): SpaceView } | null;

/** The graph as it is seen, in the colours asked for. */
function sceneOf(session: Session, theme: Theme): Scene {
  const { graph } = session.store;
  const settings = { ...graph.settings, theme };
  const colors = new Map(graph.items.flatMap((item): [string, string][] => ("color" in item ? [[item.id, shadeOf(item.color, theme)]] : item.type === "table" ? item.columns.map((c): [string, string] => [c.id, shadeOf(c.color, theme)]) : [])));
  return {
    view: session.view, size: session.size, settings, steps: { x: stepOf(session, settings.xStep), y: stepOf(session, settings.yStep) },
    layers: layersOf(session).map((layer) => ({ ...layer, color: colors.get(layer.id) ?? layer.color, isSelected: false })), pictures: picturesOf(session), imageOf: (source) => imageOf(source, () => {}),
  };
}
export const svgOf = (session: Session, theme: Theme): string => {
  const { size, store } = session;
  const ruler = document.createElement("canvas").getContext("2d")!;
  const measure = (text: string, font: string) => {
    ruler.font = font;
    return ruler.measureText(text).width;
  };
  const pen = new SvgPen(size.width, size.height, measure, (image) => (image instanceof HTMLImageElement ? image.src : ""));
  paintPlane(pen, sceneOf(session, theme));
  return pen.toString(store.graph.title || UNTITLED_GRAPH);
};
const asPng = (canvas: HTMLCanvasElement): Promise<Blob> => new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The picture is too large to make."))), "image/png"));

export async function pngOf(session: Session, theme: Theme, scale: number, space: PainterRef): Promise<Blob> {
  const { width, height } = session.size;
  const canvas = document.createElement("canvas");
  if (session.store.graph.settings.dimension === 3) {
    if (!space) throw new Error("The 3D view isn’t open yet.");
    const { painter } = space;
    const [wide, tall] = [painter.canvas.width, painter.canvas.height];
    painter.render(space.view());
    [canvas.width, canvas.height] = [wide, tall];
    const pen = canvas.getContext("2d")!;
    pen.drawImage(painter.canvas, 0, 0);
    pen.scale(wide / painter.size.width, tall / painter.size.height);
    paintLabels(pen as Pen, painter, session, space.view());
    return asPng(canvas);
  }
  [canvas.width, canvas.height] = [Math.round(width * scale), Math.round(height * scale)];
  const pen = canvas.getContext("2d");
  if (!pen) throw new Error("The picture is too large to make.");
  pen.scale(scale, scale);
  paintPlane(pen as Pen, sceneOf(session, theme));
  return asPng(canvas);
}
export const fileName = (graph: Pick<Graph, "title">, ending: string): string => `${graph.title.trim() || "Graph"}.${ending}`;

/** A page with the graph and its lines on it, handed to the browser to print. */
export async function print(session: Session, space: PainterRef, lines: string): Promise<void> {
  const { graph } = session.store;
  const url = URL.createObjectURL(await pngOf(session, graph.settings.dimension === 3 ? graph.settings.theme : "light", 3, space));
  const sheet = document.createElement("section");
  sheet.className = "print-sheet";
  const title = document.createElement("h1");
  title.textContent = graph.title || UNTITLED_GRAPH;
  const image = new Image();
  image.src = url;
  image.alt = "";
  const list = document.createElement("div");
  list.innerHTML = lines;
  sheet.append(title, image, list);
  document.body.append(sheet);
  await image.decode().catch(() => {});
  const finish = () => {
    sheet.remove();
    URL.revokeObjectURL(url);
    window.removeEventListener("afterprint", finish);
  };
  window.addEventListener("afterprint", finish);
  window.print();
}

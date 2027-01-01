import { memo } from "react";
import { litOnScreen, onScreen } from "@/lib/theme/ink";
import type { Scene, SceneItem } from "@/lib/visualisation/scene";

const round = (n: number) => Math.round(n * 100) / 100;
/** A picture's turn about its own middle. */
export const turnedBy = ({ x, y, width, height, angle }: { x: number; y: number; width: number; height: number; angle?: number }): string | undefined =>
  angle ? `rotate(${round((angle * 180) / Math.PI)} ${round(x + width / 2)} ${round(y + height / 2)})` : undefined;

export function Item({ item }: { item: SceneItem }) {
  switch (item.kind) {
    case "path": {
      const d = item.lines.map((line) => `M${line.map(([x, y]) => `${round(x)} ${round(y)}`).join("L")}${item.closed ? "Z" : ""}`).join("");
      const fill = item.lit ? litOnScreen(item.lit) : onScreen(item.fill ?? "none");
      return (
        <path d={d} fill={fill} fillOpacity={item.fillOpacity} fillRule={item.isEvenOdd ? "evenodd" : undefined} stroke={item.lit && item.stroke ? fill : onScreen(item.stroke)} strokeOpacity={item.strokeOpacity} strokeWidth={item.strokeWidth} strokeDasharray={item.dash?.join(" ")} strokeLinejoin="round" strokeLinecap={item.hasRoundEnds ? "round" : undefined} />
      );
    }
    case "rect":
      return (
        <rect x={round(item.x)} y={round(item.y)} width={round(item.width)} height={round(item.height)} fill={onScreen(item.fill ?? "none")} fillOpacity={item.fillOpacity} stroke={onScreen(item.stroke)} strokeWidth={item.strokeWidth} strokeDasharray={item.dash?.join(" ")} />
      );
    case "circle":
      return <circle cx={round(item.x)} cy={round(item.y)} r={item.radius} fill={onScreen(item.fill ?? "none")} fillOpacity={item.fillOpacity} stroke={onScreen(item.stroke)} strokeOpacity={item.strokeOpacity} strokeWidth={item.strokeWidth} />;
    case "text":
      return (
        <text x={round(item.x)} y={round(item.y)} fontSize={item.size} fill={onScreen(item.color)} textAnchor={item.anchor} className={`${item.italic ? "font-serif italic" : "tabular-nums"} ${item.halo ? "graph-label" : ""}`}>
          {item.text}
        </text>
      );
    case "image":
      return <image x={item.x} y={item.y} width={item.width} height={item.height} href={item.href} preserveAspectRatio="none" opacity={item.opacity} transform={turnedBy(item)} />;
  }
}

/** Draws a scene on the page. */
export const SceneSvg = memo(function SceneSvg({ scene, className = "" }: { scene: Scene; className?: string }) {
  return (
    <svg role="img" aria-label={scene.label} viewBox={`0 0 ${scene.width} ${scene.height}`} className={`block w-full ${className}`} style={{ aspectRatio: `${scene.width} / ${scene.height}` }}>
      {scene.items.map((item, i) => (
        <Item key={i} item={item} />
      ))}
    </svg>
  );
});

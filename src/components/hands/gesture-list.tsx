import { HandGlyph } from "./hand-glyph";
import type { Gesture } from "./words";

export function GestureList({ gestures }: { gestures: Gesture[] }) {
  return (
    <ul className="space-y-2.5">
      {gestures.map(({ pose, isBoth, name, does }) => (
        <li key={name} className="flex items-center gap-2.5">
          <span className="flex w-10 shrink-0 justify-center">
            {isBoth && <HandGlyph pose={pose} mirrored size={20} />}
            <HandGlyph pose={pose} size={isBoth ? 20 : 30} />
          </span>
          <span>
            <span className="font-medium">{name}</span>
            <span className="block text-muted">{does}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

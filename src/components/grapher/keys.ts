const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const command = () => (isMac() ? "⌘" : "Ctrl");

/** What the keyboard does, for the settings panel. */
export const shortcutsHere = (is3d: boolean): [string, string][] => [
  ["Enter", "New line"], ["Alt ↑ ↓", "Move a line"], [`${command()} Z`, "Undo"], [`${command()} Y`, "Redo"], ["Tab", "Take a suggestion"], ["\"", "Begin a note, in an empty line"],
  ...(is3d
    ? ([["← → ↑ ↓", "Turn the graph"], ["Shift ← → ↑ ↓", "Move the graph"]] as [string, string][])
    : ([["← → ↑ ↓", "Move the graph, or follow a curve"], ["T", "Trace the chosen curve"], ["Enter", "Pin what is traced"], ["F", "Fit everything in"], ["Shift drag", "Keep a point to the grid"]] as [string, string][])),
  ["+ −", "Zoom"], ["0", "Starting view"], ["Esc", "Put a tool away"],
];

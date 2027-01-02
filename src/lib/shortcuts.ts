const isApple = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);
const mod = isApple ? "⌘" : "Ctrl+";
const alt = isApple ? "⌥" : "Alt+";
const shift = isApple ? "⇧" : "Shift+";

export const keys = {
  insert: `${mod}Enter`,
  duplicate: `${mod}${shift}D`,
  remove: `${mod}${shift}Backspace`,
  moveUp: `${alt}${shift}↑`,
  moveDown: `${alt}${shift}↓`,
  inlineMath: `${mod}M`,
  command: `${mod}K`,
  symbols: `${mod}.`,
};

export const shortcuts = [
  { keys: keys.insert, does: "Insert a block below" },
  { keys: "/", does: "Choose a block, from an empty text block" },
  { keys: "↑ ↓", does: "Move between blocks at the edge of one" },
  { keys: `${alt}${shift}↑ ↓`, does: "Move the block" },
  { keys: keys.duplicate, does: "Duplicate the block" },
  { keys: keys.remove, does: "Delete the block" },
  { keys: `${keys.inlineMath} or $…$`, does: "Maths within text" },
  { keys: keys.symbols, does: "Find a symbol, while writing maths" },
  { keys: keys.command, does: "Go to the line for writing in words" },
];

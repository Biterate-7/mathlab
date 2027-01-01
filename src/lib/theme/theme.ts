/** What a person can choose. "system" follows the device, also when that changes later. */
export const THEME_CHOICES = ["light", "dark", "system"] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];
export type Theme = "light" | "dark";

/**
 * Kept in localStorage and not with the other settings: those are read from
 * IndexedDB, which only answers after the first frame has been shown.
 */
export const THEME_KEY = "mathlab:theme";
export const DARK_DEVICE = "(prefers-color-scheme: dark)";

export const choiceIn = (stored: string | null): ThemeChoice => THEME_CHOICES.find((choice) => choice === stored) ?? "system";
export const themeFor = (choice: ThemeChoice, isDeviceDark: boolean): Theme => (choice === "system" ? (isDeviceDark ? "dark" : "light") : choice);

/**
 * Runs in the head, before anything is painted, so that the wrong theme is
 * never seen. It can import nothing, and has to agree with the two above.
 * The attribute is called `theme` because MathLive's keyboard looks for that.
 */
export const THEME_SCRIPT = `(function(){var c=null;try{c=localStorage.getItem(${JSON.stringify(THEME_KEY)})}catch(e){}document.documentElement.setAttribute("theme",c==="dark"||c!=="light"&&matchMedia(${JSON.stringify(DARK_DEVICE)}).matches?"dark":"light")})()`;

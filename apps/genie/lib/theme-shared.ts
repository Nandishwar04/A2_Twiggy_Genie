export type Theme = "system" | "light" | "dark";
/** A cookie, not local storage, so that the server already sends the right theme and the page never flashes the wrong one. */
export const THEME_COOKIE = "twiggy_theme";
/** The page background, for the browser's own toolbar. The same values as --color-canvas. */
export const BROWSER_COLOR = { light: "#f4f8f7", dark: "#081a1d" };
export const asTheme = (v: unknown): Theme => (v === "light" || v === "dark" ? v : "system");

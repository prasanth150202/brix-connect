/**
 * Remember a display choice (theme, sidebar) on this device. The cookie lets the server render the page
 * with the choice already applied; localStorage outlives cookies that browsers expire early.
 */
export function savePref(name: "theme" | "sidebar", value: string) {
  try {
    localStorage.setItem(name, value);
  } catch {}
  document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=lax`;
}

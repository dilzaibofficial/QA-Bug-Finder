const STORAGE_KEY = "theme";

// Backend default ("system") means "user never chose" — this app has no
// OS-sync concept, so that resolves to light, matching the product default.
export const resolveTheme = (theme) => (theme === "dark" ? "dark" : "light");

export const getStoredTheme = () => resolveTheme(localStorage.getItem(STORAGE_KEY));

export const applyTheme = (theme) => {
  const resolved = resolveTheme(theme);
  document.documentElement.setAttribute("data-theme", resolved);
  localStorage.setItem(STORAGE_KEY, resolved);
  return resolved;
};

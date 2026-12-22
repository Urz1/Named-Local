// Runs before first paint so there is no flash of the wrong theme. External file: the CSP has no 'unsafe-inline' for scripts.
try {
  const t = localStorage.getItem("nl.theme");
  if (t === "dark" || (t !== "light" && matchMedia("(prefers-color-scheme: dark)").matches)) {
    document.documentElement.classList.add("dark");
  }
} catch {
  /* storage blocked: stay on the default theme */
}

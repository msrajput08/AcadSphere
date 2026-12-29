try {
  if (localStorage.theme === "dark") document.documentElement.dataset.theme = "dark";
} catch {
  // Browsers can disable persistence. The page still supports theme changes.
}

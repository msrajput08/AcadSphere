// Treat optional preferences differently from work the user expects to persist.
export function read(key, tab = false) {
  try {
    return (tab ? sessionStorage : localStorage).getItem(key);
  } catch {
    return null;
  }
}
export function readJSON(key, fallback, tab = false) {
  try {
    const value = JSON.parse(read(key, tab));
    return value ?? fallback;
  } catch {
    return fallback;
  }
}
export function write(key, value, tab = false) {
  try {
    (tab ? sessionStorage : localStorage).setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
export function forget(key, tab = false) {
  try {
    (tab ? sessionStorage : localStorage).removeItem(key);
  } catch {
    // Access may be disabled by the browser.
  }
}

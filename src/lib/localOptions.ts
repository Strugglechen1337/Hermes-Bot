export function readPref(key: string, fallback = "") {
  try {
    return localStorage.getItem("hp.option." + key) ?? fallback;
  } catch {
    return fallback;
  }
}
export function savePref(key: string, value: string) {
  try {
    localStorage.setItem("hp.option." + key, value);
    return true;
  } catch {
    return false;
  }
}
export function quiet(mode: string, hour: number) {
  return mode === "silent" || (mode === "night" && (hour >= 22 || hour < 7));
}

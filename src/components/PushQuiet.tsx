import { useEffect, useState } from "react";

const cacheName = "hp-push-options-v1";
const locationKey = "/__hp_push_mode";
const modes = [
  ["normal", "Standard"],
  ["bundle", "Chats je Bot oder Gruppe bündeln"],
  ["night", "Nachtruhe von 22 bis 7 Uhr"],
  ["silent", "Chat- und Feed-Hinweise lautlos"],
];
export function PushQuiet() {
  const [mode, setMode] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    if (!("caches" in window) || !("serviceWorker" in navigator)) return;
    void caches
      .open(cacheName)
      .then((cache) => cache.match(locationKey))
      .then((r) => r?.text())
      .then((v) => {
        if (alive) setMode(v || "normal");
      })
      .catch(() => {
        if (alive) setError(true);
      });
    return () => {
      alive = false;
    };
  }, []);
  async function save(next: string) {
    setBusy(true);
    setError(false);
    try {
      const cache = await caches.open(cacheName);
      await cache.put(locationKey, new Response(next));
      setMode(next);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {mode && (
        <label>
          System-Push auf diesem Gerät
          <select
            className="input"
            value={mode}
            disabled={busy}
            onChange={(e) => void save(e.target.value)}
          >
            {modes.map(([id, text]) => (
              <option key={id} value={id}>
                {text}
              </option>
            ))}
          </select>
        </label>
      )}
      {error && (
        <p role="alert">
          Push-Einstellung konnte nicht gespeichert oder gelesen werden.
        </p>
      )}
      <p className="settings-hint">
        {mode
          ? "Für bereits aktivierte Push-Nachrichten. Freigaben und Warnungen bleiben unverändert. Ton und Bündelung hängen vom Betriebssystem ab."
          : "System-Push wird von diesen App-Hinweisen unabhängig gesteuert."}
      </p>
    </>
  );
}

import { Check, ChevronDown, ChevronLeft, ChevronUp, ClipboardPaste, Circle, Hand, Minus, Monitor, Plus, Square, X } from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { insertBrowserText, recordBrowser, scrollBrowser } from "../lib/hermesApi";

interface BrowserDesktopViewProps {
  /** Desktop id (the CDP port the bots attach to), e.g. `9223`. */
  id: string;
  /** App-relative path of the proxied desktop, e.g. `/desk/9223/`. */
  path: string;
  botLabel: string;
  deskLabel?: string;
  avatar?: React.ReactNode;
  onClose: () => void;
  /** User finished helping: the bot should carry on from the current browser state. */
  onDone?: () => void;
  /** User recorded a task: hand the recorded steps to the bot so it can build a skill. */
  onTeach?: (taskName: string, steps: string) => void;
  initiallyRecording?: boolean;
}

const DENSITY_KEY = "hermes-pocket.deskDensity";
const MIN_DENSITY = 1;
const MAX_DENSITY = 3;
const DENSITY_STEP = 0.25;

/** Portrait needs larger print than landscape, so the size is remembered per orientation. */
function loadDensity(landscape: boolean): number {
  try {
    const n = Number(localStorage.getItem(`${DENSITY_KEY}.${landscape ? "land" : "port"}`));
    if (Number.isFinite(n) && n >= MIN_DENSITY && n <= MAX_DENSITY) return n;
  } catch {
    // ignore
  }
  return landscape ? 1.5 : 1.25;
}

function useMediaMatch(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatches(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return matches;
}

function useLandscape(): boolean {
  return useMediaMatch("(orientation: landscape)");
}

function useCompactPortrait(): boolean {
  return useMediaMatch("(max-width: 640px) and (orientation: portrait)");
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/**
 * Full-screen live view of the browser a bot works in. Touches are blocked until the user taps
 * "Steuerung übernehmen", so scrolling the page never moves the bot's mouse by accident.
 * The remote screen gets (view size × density) pixels and is scaled to fit, so a higher density
 * shows more of the page in smaller print. Edges keep clear of the notch. The desktop is served
 * through the app's own session (no second password); "Einfügen" types text into the focused
 * field of the shown page and ▲/▼ scroll it.
 */
export const BrowserDesktopView: React.FC<BrowserDesktopViewProps> = ({
  id,
  path,
  botLabel,
  deskLabel,
  avatar,
  onClose,
  onDone,
  onTeach,
  initiallyRecording = false,
}) => {
  const landscape = useLandscape();
  const compactPortrait = useCompactPortrait();
  const [controlling, setControlling] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [pasteBusy, setPasteBusy] = useState(false);
  const [pasteMsg, setPasteMsg] = useState<string | null>(null);
  const [density, setDensity] = useState(() => loadDensity(landscape));
  useEffect(() => {
    setDensity(loadDensity(landscape));
  }, [landscape]);
  const [recording, setRecording] = useState(initiallyRecording);
  const [teachOpen, setTeachOpen] = useState(false);
  const [taskName, setTaskName] = useState("");
  const [teachBusy, setTeachBusy] = useState(false);
  const [teachMsg, setTeachMsg] = useState<string | null>(null);
  const [appliedRes, setAppliedRes] = useState<string | null>(null);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const loadedRef = useRef(false);
  const lastResKeyRef = useRef<string | null>(null);
  const pendingResTimerRef = useRef<number | null>(null);

  const applyResolution = useCallback(
    (force = false) => {
      if (!loadedRef.current) return;
      const win = frameRef.current?.contentWindow;
      const box = boxRef.current;
      if (!win || !box) return;
      const rect = box.getBoundingClientRect();
      if (rect.width < 50 || rect.height < 50) return;
      const width = Math.min(4000, even(rect.width * density));
      const height = Math.min(4000, even(rect.height * density));
      const key = `${width}×${height}`;
      if (!force && lastResKeyRef.current === key) return;

      const hadPrev = lastResKeyRef.current !== null && lastResKeyRef.current !== key;
      lastResKeyRef.current = key;
      const origin = window.location.origin;

      if (pendingResTimerRef.current !== null) {
        window.clearTimeout(pendingResTimerRef.current);
        pendingResTimerRef.current = null;
      }

      if (hadPrev) {
        // Leave a previous manual size first only when actually changing resolution.
        win.postMessage({ type: "resetResolutionToWindow" }, origin);
        pendingResTimerRef.current = window.setTimeout(() => {
          pendingResTimerRef.current = null;
          win.postMessage({ type: "setScaleLocally", value: true }, origin);
          win.postMessage({ type: "setManualResolution", width, height }, origin);
        }, 200);
      } else {
        win.postMessage({ type: "setScaleLocally", value: true }, origin);
        win.postMessage({ type: "setManualResolution", width, height }, origin);
      }
      setAppliedRes(key);
    },
    [density]
  );

  // Re-apply cleanly when the user changes zoom density or rotates the screen.
  useEffect(() => {
    applyResolution(false);
  }, [applyResolution]);

  useEffect(() => {
    return () => {
      if (pendingResTimerRef.current !== null) {
        window.clearTimeout(pendingResTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    let timer: number | undefined;
    const ro = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => applyResolution(false), 350);
    });
    ro.observe(box);
    return () => {
      window.clearTimeout(timer);
      ro.disconnect();
    };
  }, [applyResolution]);

  function changeDensity(delta: number) {
    // Bigger print = fewer remote pixels per view pixel.
    const next = Math.min(MAX_DENSITY, Math.max(MIN_DENSITY, Math.round((density + delta) * 100) / 100));
    setDensity(next);
    try {
      localStorage.setItem(`${DENSITY_KEY}.${landscape ? "land" : "port"}`, String(next));
    } catch {
      // ignore
    }
  }

  async function readClipboard() {
    try {
      setPasteText(await navigator.clipboard.readText());
      setPasteMsg(null);
    } catch {
      setPasteMsg("Zwischenablage nicht lesbar – Text bitte ins Feld einfügen (lange tippen → Einfügen).");
    }
  }

  async function sendText() {
    if (!pasteText || pasteBusy) return;
    setPasteBusy(true);
    setPasteMsg(null);
    try {
      await insertBrowserText(id, pasteText);
      setPasteText("");
      setPasteOpen(false);
    } catch {
      setPasteMsg("Konnte nicht eingefügt werden. Tippe zuerst im Browser in das Eingabefeld.");
    } finally {
      setPasteBusy(false);
    }
  }

  async function startTeach() {
    if (!taskName.trim() || teachBusy) return;
    setTeachBusy(true);
    setTeachMsg(null);
    try {
      await recordBrowser(id, "start");
      setRecording(true);
      setTeachOpen(false);
      setControlling(true);
    } catch {
      setTeachMsg("Aufnahme konnte nicht gestartet werden.");
    } finally {
      setTeachBusy(false);
    }
  }

  async function stopTeach() {
    if (teachBusy) return;
    setTeachBusy(true);
    try {
      const res = await recordBrowser(id, "stop");
      setRecording(false);
      if (!res.steps || !res.count) {
        setTeachMsg("Es wurde nichts aufgezeichnet. Bedien die Seite mit „Steuerung übernehmen“ und versuch es nochmal.");
        setTeachOpen(true);
        return;
      }
      onTeach?.(taskName.trim() || "Neue Aufgabe", res.steps);
    } catch {
      setTeachMsg("Aufnahme konnte nicht beendet werden.");
      setTeachOpen(true); // the message is shown in there
    } finally {
      setTeachBusy(false);
    }
  }

  function scroll(direction: "up" | "down") {
    void scrollBrowser(id, direction).catch(() => undefined);
  }

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || ev.defaultPrevented) return;
      // handled here: the app-wide Escape must not close the sheets below as well
      ev.preventDefault();
      ev.stopPropagation();
      if (pasteOpen) {
        setPasteOpen(false);
        return;
      }
      if (teachOpen) {
        setTeachOpen(false);
        return;
      }
      onClose();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose, pasteOpen, teachOpen]);

  const closeButton = (
    <button
      type="button"
      className="icon-btn ghost browser-desk-btn"
      aria-label="Live-Browser schließen"
      title="Schließen (Esc)"
      onClick={onClose}
    >
      <X size={20} />
    </button>
  );

  const dialog = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Browser von ${botLabel}`}
      style={{ position: "fixed", inset: 0, zIndex: 9000, background: "#000", display: "flex", flexDirection: "column" }}
    >
      <header
        className={`browser-desk-header${landscape ? " is-landscape" : ""}${compactPortrait ? " is-compact-portrait" : ""}`}
      >
        <div className="browser-desk-title-row">
          <button
            type="button"
            className="glass-circle-btn browser-desk-btn"
            aria-label="Zurück"
            onClick={onClose}
          >
            <ChevronLeft size={20} />
          </button>
          <div className="browser-desk-identity">
            {!landscape && <div className="browser-desk-avatar">{avatar}</div>}
            <div className="browser-desk-labels">
              <div className="browser-desk-bot">{botLabel}</div>
              {deskLabel && !landscape && (
                <div className="browser-desk-sub">
                  <Monitor size={11} style={{ flexShrink: 0 }} />
                  <span>{deskLabel}</span>
                </div>
              )}
            </div>
          </div>
          {compactPortrait && closeButton}
        </div>
        <div className="browser-desk-controls">
          <button
            type="button"
            className="icon-btn ghost browser-desk-btn"
            aria-label="Größer darstellen"
            disabled={density <= MIN_DENSITY}
            onClick={() => changeDensity(-DENSITY_STEP)}
          >
            <Plus size={18} />
          </button>
          <button
            type="button"
            className="icon-btn ghost browser-desk-btn"
            aria-label="Kleiner darstellen"
            disabled={density >= MAX_DENSITY}
            onClick={() => changeDensity(DENSITY_STEP)}
          >
            <Minus size={18} />
          </button>
          {appliedRes && <span className="browser-desk-res">{appliedRes}</span>}
          <button
            type="button"
            className="btn browser-desk-paste"
            onClick={() => setPasteOpen((v) => !v)}
          >
            <ClipboardPaste size={16} /> Einfügen
          </button>
          {!compactPortrait && closeButton}
        </div>
      </header>

      {teachOpen && (
        <div style={{ padding: 10, background: "var(--bg, #0b0b0f)", borderBottom: "1px solid var(--border, #222)" }}>
          <input
            className="input"
            value={taskName}
            onChange={(e) => setTaskName(e.target.value)}
            placeholder="Name der Aufgabe, z. B. Rechnung herunterladen"
            style={{ width: "100%", boxSizing: "border-box", fontSize: 16 }}
          />
          <p style={{ fontSize: "0.76rem", color: "var(--text-muted, #888)", margin: "6px 0" }}>
            Mach die Aufgabe einmal vor. Passwörter, Codes und Kartendaten werden nicht aufgezeichnet.
          </p>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn primary" disabled={!taskName.trim() || teachBusy} onClick={() => void startTeach()}>
              <Circle size={14} /> Aufnahme starten
            </button>
            <button type="button" className="icon-btn ghost" aria-label="Schließen" onClick={() => setTeachOpen(false)}>
              <X size={18} />
            </button>
          </div>
          {teachMsg && <p style={{ fontSize: "0.78rem", color: "var(--text-muted, #888)", margin: "6px 0 0" }}>{teachMsg}</p>}
        </div>
      )}

      {pasteOpen && (
        <div style={{ padding: 10, background: "var(--bg, #0b0b0f)", borderBottom: "1px solid var(--border, #222)" }}>
          <textarea
            className="textarea"
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder="Text hier einfügen – er wird in das markierte Feld im Browser geschrieben"
            rows={3}
            style={{ width: "100%", boxSizing: "border-box", fontSize: 16 }}
          />
          <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "center" }}>
            <button type="button" className="btn" onClick={() => void readClipboard()}>
              Aus Zwischenablage
            </button>
            <button type="button" className="btn primary" disabled={!pasteText || pasteBusy} onClick={() => void sendText()}>
              {pasteBusy ? "Sende…" : "In Browser schreiben"}
            </button>
            <button type="button" className="icon-btn ghost" aria-label="Schließen" onClick={() => setPasteOpen(false)}>
              <X size={18} />
            </button>
          </div>
          {pasteMsg && <p style={{ fontSize: "0.78rem", color: "var(--text-muted, #888)", margin: "6px 0 0" }}>{pasteMsg}</p>}
        </div>
      )}

      <div
        ref={boxRef}
        style={{
          position: "relative",
          flex: 1,
          minHeight: 0,
          // Keep the stream clear of the notch / rounded corners so edge controls stay reachable.
          marginLeft: "env(safe-area-inset-left, 0px)",
          marginRight: "env(safe-area-inset-right, 0px)",
          marginBottom: "env(safe-area-inset-bottom, 0px)",
        }}
      >
        <iframe
          ref={frameRef}
          title={`Browser von ${botLabel}`}
          src={path}
          allow="clipboard-read; clipboard-write; fullscreen"
          onLoad={() => {
            loadedRef.current = true;
            lastResKeyRef.current = null;
            if (pendingResTimerRef.current !== null) {
              window.clearTimeout(pendingResTimerRef.current);
            }
            pendingResTimerRef.current = window.setTimeout(() => {
              pendingResTimerRef.current = null;
              applyResolution(true);
            }, 900);
          }}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0, background: "#000" }}
        />
        {!controlling && (
          <div aria-hidden="true" style={{ position: "absolute", inset: 0, background: "transparent", touchAction: "none" }} />
        )}
        <div
          style={{
            position: "absolute",
            left: 14,
            right: 68,
            bottom: 14,
            zIndex: 2,
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            gap: 8,
            pointerEvents: "none",
          }}
        >
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", pointerEvents: "auto" }}>
            {recording ? (
              <button type="button" className="btn sm primary" disabled={teachBusy} onClick={() => void stopTeach()} style={{ borderRadius: 999 }}>
                <Square size={14} /> Aufnahme beenden &amp; Bot lernen lassen
              </button>
            ) : (
              onTeach && (
                <button type="button" className="btn sm" onClick={() => setTeachOpen((v) => !v)} style={{ borderRadius: 999 }}>
                  <Circle size={14} /> Aufgabe vormachen
                </button>
              )
            )}
            {onDone && !recording && (
              <button type="button" className="btn sm primary" onClick={onDone} style={{ borderRadius: 999 }}>
                <Check size={16} /> Ich bin fertig
              </button>
            )}
          </div>
          <button
            type="button"
            className="btn sm"
            onClick={() => setControlling((v) => !v)}
            style={{ borderRadius: 999, pointerEvents: "auto" }}
          >
            <Hand size={16} /> {controlling ? "Steuerung abgeben" : "Steuerung übernehmen"}
          </button>
        </div>
        <div
          style={{
            position: "absolute",
            right: 12,
            top: "50%",
            transform: "translateY(-50%)",
            zIndex: 2,
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <button type="button" className="glass-circle-btn" aria-label="Seite hoch scrollen" onClick={() => scroll("up")}>
            <ChevronUp size={22} />
          </button>
          <button type="button" className="glass-circle-btn" aria-label="Seite runter scrollen" onClick={() => scroll("down")}>
            <ChevronDown size={22} />
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(dialog, document.body) : dialog;
};

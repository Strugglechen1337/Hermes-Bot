import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, Check, Copy, ExternalLink, LogOut, ShieldCheck } from "lucide-react";
import {
  cancelOAuthSession,
  disconnectOAuthProvider,
  fetchOAuthProviders,
  pollOAuthLogin,
  startOAuthLogin,
  type OAuthDeviceStart,
  type OAuthProviderInfo,
} from "../lib/hermesApi";

/** Friendly names; Hermes' own label is used for everything else. */
const NICE_NAMES: Record<string, { title: string; sub: string }> = {
  "openai-codex": { title: "ChatGPT-Konto", sub: "Mit deinem ChatGPT-Abo (Plus, Pro, Team) anmelden, kein API-Key nötig" },
};

type Phase =
  | { kind: "idle" }
  | { kind: "starting"; provider: string }
  | { kind: "waiting"; provider: string; start: OAuthDeviceStart }
  | { kind: "done"; provider: string }
  | { kind: "error"; provider: string; message: string };

/** Sign in to an AI provider with an account instead of an API key (device-code OAuth through Hermes). */
export const OAuthLoginCard: React.FC = () => {
  const [providers, setProviders] = useState<OAuthProviderInfo[] | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [copied, setCopied] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState<string | null>(null);
  const aliveRef = useRef(true);
  const sessionRef = useRef<{ provider: string; id: string } | null>(null);

  const reload = useCallback(async () => {
    try {
      const list = await fetchOAuthProviders();
      if (aliveRef.current) setProviders(list.filter((p) => p.flow === "device_code"));
    } catch {
      if (aliveRef.current) setProviders([]);
    }
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    void reload();
    return () => {
      aliveRef.current = false;
      // leaving the sheet cancels a login that is still waiting
      const s = sessionRef.current;
      if (s) void cancelOAuthSession(s.id).catch(() => undefined);
    };
  }, [reload]);

  async function begin(providerId: string) {
    setPhase({ kind: "starting", provider: providerId });
    try {
      const start = await startOAuthLogin(providerId);
      sessionRef.current = { provider: providerId, id: start.session_id };
      setPhase({ kind: "waiting", provider: providerId, start });
      // long-poll until the user approves in the other tab
      const deadline = Date.now() + Math.max(60, start.expires_in) * 1000;
      let failures = 0;
      while (aliveRef.current && sessionRef.current?.id === start.session_id && Date.now() < deadline) {
        let res: { status: string; error_message?: string | null };
        try {
          // The app's proxy gives up after 15 s, so the long-poll stays below that.
          res = await pollOAuthLogin(providerId, start.session_id, 10);
          failures = 0;
        } catch (pollErr) {
          failures += 1;
          if (failures >= 6) throw pollErr;
          await new Promise((resolve) => window.setTimeout(resolve, 2000));
          continue;
        }
        if (!aliveRef.current || sessionRef.current?.id !== start.session_id) return;
        if (res.status === "approved") {
          sessionRef.current = null;
          setPhase({ kind: "done", provider: providerId });
          await reload();
          return;
        }
        if (res.status !== "pending") {
          sessionRef.current = null;
          setPhase({
            kind: "error",
            provider: providerId,
            message:
              res.status === "expired"
                ? "Der Code ist abgelaufen. Bitte noch einmal starten."
                : res.status === "cancelled"
                  ? "Anmeldung abgebrochen."
                  : res.error_message || "Anmeldung fehlgeschlagen.",
          });
          return;
        }
      }
      if (aliveRef.current && sessionRef.current?.id === start.session_id) {
        sessionRef.current = null;
        setPhase({ kind: "error", provider: providerId, message: "Zeit abgelaufen. Bitte noch einmal starten." });
      }
    } catch (err) {
      sessionRef.current = null;
      if (aliveRef.current) {
        setPhase({
          kind: "error",
          provider: providerId,
          message: err instanceof Error ? err.message : "Anmeldung konnte nicht gestartet werden.",
        });
      }
    }
  }

  async function cancel() {
    const s = sessionRef.current;
    sessionRef.current = null;
    setPhase({ kind: "idle" });
    if (s) await cancelOAuthSession(s.id).catch(() => undefined);
  }

  async function disconnect(providerId: string) {
    setConfirmDisconnect(null);
    try {
      await disconnectOAuthProvider(providerId);
      await reload();
    } catch (err) {
      setPhase({
        kind: "error",
        provider: providerId,
        message: err instanceof Error ? err.message : "Trennen fehlgeschlagen.",
      });
    }
  }

  if (!providers || providers.length === 0) return null;
  const sorted = [...providers].sort((a, b) => (a.id === "openai-codex" ? -1 : b.id === "openai-codex" ? 1 : 0));

  return (
    <div className="oauth-block">
      <div className="ui-group-title">Mit Konto anmelden</div>
      <div className="ui-group">
        {sorted.map((p) => {
          const nice = NICE_NAMES[p.id];
          const connected = Boolean(p.status && (p.status as { logged_in?: boolean }).logged_in);
          const busy = phase.kind !== "idle" && "provider" in phase && phase.provider === p.id;
          return (
            <div key={p.id}>
              <div className="ui-row ui-row-static">
                <span className="ui-row-icon">
                  <ShieldCheck size={18} />
                </span>
                <span className="ui-row-label">
                  {nice?.title || p.name}
                  <span className="ui-row-hint">{nice?.sub || "Anmeldung mit Konto (OAuth)"}</span>
                </span>
                {connected ? (
                  <span className="pill ok">
                    <Check size={12} /> Verbunden
                  </span>
                ) : null}
              </div>
              <div className="ui-row-extra">
                {phase.kind === "waiting" && phase.provider === p.id ? (
                  <div className="oauth-steps">
                    <ol>
                      <li>
                        Öffne die Anmeldeseite
                        <button
                          type="button"
                          className="btn sm primary"
                          style={{ marginLeft: 8 }}
                          onClick={() => window.open(phase.start.verification_url, "_blank", "noopener")}
                        >
                          <ExternalLink size={13} /> Seite öffnen
                        </button>
                      </li>
                      <li>
                        Gib diesen Code ein:
                        <div className="oauth-code" aria-label="Anmeldecode">
                          {phase.start.user_code}
                          <button
                            type="button"
                            className="icon-btn ghost"
                            aria-label="Code kopieren"
                            onClick={() => {
                              void navigator.clipboard?.writeText(phase.start.user_code).then(() => {
                                setCopied(true);
                                window.setTimeout(() => setCopied(false), 1500);
                              });
                            }}
                          >
                            {copied ? <Check size={16} /> : <Copy size={16} />}
                          </button>
                        </div>
                      </li>
                      <li>Bestätige dort. Hier geht es dann automatisch weiter.</li>
                    </ol>
                    <div className="oauth-wait">
                      <span className="pulse-dot" /> Warte auf deine Bestätigung …
                      <button type="button" className="btn sm" style={{ marginLeft: "auto" }} onClick={() => void cancel()}>
                        Abbrechen
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {phase.kind === "done" && phase.provider === p.id && (
                      <div className="notice ok" style={{ marginBottom: 10 }}>
                        <Check size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                        <span>
                          Angemeldet. Wähle jetzt im Menü eines Bots unter Modell den Anbieter „{nice?.title || p.name}“.
                        </span>
                      </div>
                    )}
                    {phase.kind === "error" && phase.provider === p.id && (
                      <div className="notice err" style={{ marginBottom: 10 }}>
                        <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                        <span>{phase.message}</span>
                      </div>
                    )}
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className={`btn sm${connected ? "" : " primary"}`}
                        disabled={busy && phase.kind === "starting"}
                        onClick={() => void begin(p.id)}
                      >
                        {busy && phase.kind === "starting" ? "Starte …" : connected ? "Neu anmelden" : "Anmelden"}
                      </button>
                      {connected &&
                        p.disconnectable &&
                        (confirmDisconnect === p.id ? (
                          <button type="button" className="btn sm danger" onClick={() => void disconnect(p.id)}>
                            Wirklich trennen?
                          </button>
                        ) : (
                          <button type="button" className="btn sm" onClick={() => setConfirmDisconnect(p.id)}>
                            <LogOut size={13} /> Trennen
                          </button>
                        ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

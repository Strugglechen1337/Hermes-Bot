import React, { useEffect, useState } from "react";
import { Check, ChevronRight, X } from "lucide-react";
import type { HermesProfile } from "../../shared/types";
import { fetchBrowserAssignment } from "../lib/hermesApi";
import { fetchPushStatus } from "../lib/pushClient";

const DISMISS_KEY = "hermes-pocket.gettingStarted.dismissed";

function isHomeScreenApp(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    (navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

interface Step {
  key: string;
  title: string;
  hint: string;
  done: boolean;
  optional?: boolean;
  action?: { label: string; run: () => void };
}

/** A short checklist for a fresh installation: AI key, first bot, notifications, home-screen app, browsers. */
export const GettingStartedCard: React.FC<{
  profiles: HermesProfile[];
  onCreateBot: () => void;
  onOpenAiProviders: () => void;
  onOpenAccount: () => void;
}> = ({ profiles, onCreateBot, onOpenAiProviders, onOpenAccount }) => {
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [pushOn, setPushOn] = useState<boolean | null>(null);
  const [browsers, setBrowsers] = useState<boolean | null>(null);

  useEffect(() => {
    if (dismissed) return;
    let cancelled = false;
    void fetchPushStatus()
      .then((s) => {
        if (!cancelled) setPushOn(s.subscribed);
      })
      .catch(() => {
        if (!cancelled) setPushOn(false);
      });
    void fetchBrowserAssignment("default")
      .then((r) => {
        if (!cancelled) setBrowsers(r.installed);
      })
      .catch(() => {
        if (!cancelled) setBrowsers(false);
      });
    return () => {
      cancelled = true;
    };
  }, [dismissed]);

  if (dismissed || profiles.length === 0 || pushOn === null || browsers === null) return null;

  const steps: Step[] = [
    {
      key: "ai",
      title: "KI verbinden",
      hint: "API-Key eintragen oder mit ChatGPT anmelden",
      done: profiles.some((p) => Boolean(p.provider && p.model)),
      action: { label: "Verbinden", run: onOpenAiProviders },
    },
    {
      key: "bot",
      title: "Ersten Bot anlegen",
      hint: "Plus oben, Name und Aufgabe festlegen",
      done: profiles.some((p) => !p.is_default && p.name !== "default"),
      action: { label: "Anlegen", run: onCreateBot },
    },
    {
      key: "home",
      title: "Zum Home-Bildschirm",
      hint: "Safari, Teilen, Zum Home-Bildschirm",
      done: isHomeScreenApp(),
    },
    {
      key: "push",
      title: "Mitteilungen einschalten",
      hint: "Damit du Antworten und Rückfragen siehst",
      done: pushOn,
      action: { label: "Einschalten", run: onOpenAccount },
    },
    {
      key: "browser",
      title: "Live-Browser für die Bots",
      hint: browsers ? "Installiert" : "Optional, wird auf dem Server installiert (siehe Anleitung)",
      done: browsers,
      optional: true,
    },
  ];
  const required = steps.filter((s) => !s.optional);
  if (required.every((s) => s.done)) return null;
  // A set-up installation (KI and several bots) opened on another device or in a browser: only the
  // device steps are open there, which is no reason to greet the user with a checklist again.
  const setUp = steps[0].done && steps[1].done && profiles.length >= 3;
  if (setUp) return null;
  const doneCount = required.filter((s) => s.done).length;

  return (
    <section className="getting-started" aria-label="Erste Schritte">
      <div className="getting-started-head">
        <span>
          Erste Schritte <span className="getting-started-count">{doneCount} von {required.length}</span>
        </span>
        <button
          type="button"
          className="icon-btn ghost"
          aria-label="Erste Schritte ausblenden"
          onClick={() => {
            setDismissed(true);
            try {
              localStorage.setItem(DISMISS_KEY, "1");
            } catch {
              // ignore storage errors
            }
          }}
        >
          <X size={16} />
        </button>
      </div>
      <div className="getting-started-bar" aria-hidden="true">
        <span style={{ width: `${(doneCount / required.length) * 100}%` }} />
      </div>
      <ul className="getting-started-list">
        {steps.map((s) => (
          <li key={s.key} className={s.done ? "done" : ""}>
            <span className="getting-started-mark">{s.done ? <Check size={14} /> : null}</span>
            <span className="getting-started-text">
              <strong>{s.title}</strong>
              <span>{s.hint}</span>
            </span>
            {!s.done && s.action && (
              <button type="button" className="btn sm" onClick={s.action.run}>
                {s.action.label} <ChevronRight size={14} />
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
};

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Package, RefreshCw, X } from "lucide-react";
import { fetchCronJobs, fetchPackages, triggerCronJob, type PackageEntryDto } from "../lib/hermesApi";
import { formatRelativeTime } from "../lib/format";
import { packageJobProfile, pickPackageRefreshJobs } from "../lib/packageRefresh";
import { buildCarrierTrackingUrl, inferPackageProgress, type DetectedPackageCard } from "../lib/secretDetection";
import { PackageTrackingCard } from "./PackageTrackingCard";
import { Sheet } from "./Sheet";

const POLL_INTERVAL_MS = 3000;
const MAX_POLL_ATTEMPTS = 20;

/** "Di. 1. Dez." from "2026-12-01"; anything else as the bot wrote it. */
function arrivalText(arrival: string | null): string | undefined {
  if (!arrival) return undefined;
  const m = arrival.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return arrival;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "short" });
}

function toCard(p: PackageEntryDto): DetectedPackageCard {
  const carrier = p.carrier || "Paketdienst";
  const trackingUrl = buildCarrierTrackingUrl(carrier, p.trackingNumber || undefined);
  return {
    shop: p.shop,
    product: p.product,
    status: p.status,
    ...(arrivalText(p.arrival) ? { eta: arrivalText(p.arrival) } : {}),
    carrier,
    ...(p.orderNumber ? { orderNumber: p.orderNumber } : {}),
    ...(p.trackingNumber ? { trackingNumber: p.trackingNumber } : {}),
    ...(trackingUrl ? { trackingUrl } : {}),
    progress: inferPackageProgress(p.status),
  };
}

export interface PackagesSheetProps {
  open: boolean;
  onClose: () => void;
  /** Non-private/visible bot names whose package routines may be triggered. */
  allowedBots?: string[];
}

/** All shipments the bots track, in one place: on their way first, delivered ones for three more days. */
export const PackagesSheet: React.FC<PackagesSheetProps> = ({ open, onClose, allowedBots }) => {
  const [data, setData] = useState<{ packages: PackageEntryDto[]; updatedAt: number | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const openRef = useRef(open);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    openRef.current = open;
    if (!open) {
      stopPolling();
      setRefreshing(false);
      return;
    }
    let cancelled = false;
    setError(null);
    setStatusNote(null);
    void fetchPackages()
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch(() => {
        if (!cancelled) setError("Pakete konnten nicht geladen werden.");
      });
    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [open, stopPolling]);

  const handleRefresh = useCallback(async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    if (refreshing) return;
    stopPolling();
    setRefreshing(true);
    setError(null);
    setStatusNote("Prüfe Paket-Routine…");

    const beforeUpdatedAt = data?.updatedAt ?? null;
    const packageBots = Array.from(
      new Set((data?.packages || []).map((p) => p.bot).filter(Boolean))
    );

    try {
      let matchedJobs: Awaited<ReturnType<typeof fetchCronJobs>> = [];
      try {
        const allJobs = await fetchCronJobs("all");
        matchedJobs = pickPackageRefreshJobs(allJobs, { packageBots, allowedBots });
      } catch {
        matchedJobs = [];
      }

      if (!openRef.current) return;

      if (matchedJobs.length === 0) {
        const fresh = await fetchPackages();
        if (!openRef.current) return;
        setData(fresh);
        setRefreshing(false);
        setStatusNote("Ansicht aktualisiert (keine aktive Paket-Routine gefunden).");
        return;
      }

      await Promise.all(
        matchedJobs.map((job) => triggerCronJob(job.id, packageJobProfile(job)))
      );
      if (!openRef.current) return;

      const names = matchedJobs.map((j) => j.name || j.id).join(", ");
      setStatusNote(`Paketprüfung gestartet („${names}“) – warte auf Update…`);

      let attempts = 0;
      const poll = async () => {
        if (!openRef.current) return;
        attempts += 1;
        try {
          const fresh = await fetchPackages();
          if (!openRef.current) return;
          setData(fresh);
          const changed =
            fresh.updatedAt !== null &&
            (beforeUpdatedAt === null || fresh.updatedAt > beforeUpdatedAt);
          if (changed) {
            setRefreshing(false);
            setStatusNote("Pakete aktualisiert.");
            return;
          }
        } catch {
          // Keep polling on transient read errors until attempts run out
        }

        if (attempts >= MAX_POLL_ATTEMPTS) {
          setRefreshing(false);
          setStatusNote("Prüfung gestartet – bisher keine neuen Paketdaten.");
          return;
        }
        pollTimerRef.current = window.setTimeout(() => {
          void poll();
        }, POLL_INTERVAL_MS);
      };

      pollTimerRef.current = window.setTimeout(() => {
        void poll();
      }, POLL_INTERVAL_MS);
    } catch (err) {
      if (!openRef.current) return;
      setRefreshing(false);
      setStatusNote(null);
      setError(
        err instanceof Error && err.message
          ? `Aktualisierung fehlgeschlagen: ${err.message}`
          : "Paketprüfung konnte nicht gestartet werden."
      );
    }
  }, [allowedBots, data, refreshing, stopPolling]);

  const onTheWay = (data?.packages || []).filter((p) => !p.delivered);
  const delivered = (data?.packages || []).filter((p) => p.delivered);
  const key = (p: PackageEntryDto, i: number) => `${p.bot}-${p.trackingNumber || p.orderNumber || p.product}-${i}`;

  return (
    <Sheet open={open} onClose={onClose}>
      <div className="sheet-header">
        <h2 className="sheet-title">Pakete</h2>
        <div style={{ display: "flex", gap: 6 }}>
          <button
            type="button"
            className="icon-btn ghost"
            aria-label="Pakete aktualisieren"
            title="Paketprüfung jetzt starten"
            disabled={refreshing}
            onClick={(e) => {
              void handleRefresh(e);
            }}
          >
            <RefreshCw size={17} className={refreshing ? "spin" : undefined} />
          </button>
          <button type="button" className="icon-btn ghost" aria-label="Schließen" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
      </div>

      {statusNote && (
        <p className="packages-refresh-status" role="status" aria-live="polite">
          {statusNote}
        </p>
      )}
      {error && <p className="settings-hint">{error}</p>}
      {!error && data === null && <p className="settings-hint">Lädt…</p>}
      {data && data.packages.length === 0 && (
        <div className="empty-state" style={{ padding: "24px 12px" }}>
          <Package size={28} style={{ color: "var(--text-muted)" }} />
          <h3>Keine Sendungen unterwegs</h3>
          <p>Sobald ein Bot eine Versandmail findet, erscheint das Paket hier.</p>
        </div>
      )}

      {onTheWay.length > 0 && (
        <>
          <div className="task-section-title">Unterwegs ({onTheWay.length})</div>
          <div className="packages-list">
            {onTheWay.map((p, i) => (
              <PackageTrackingCard key={key(p, i)} pkg={toCard(p)} />
            ))}
          </div>
        </>
      )}
      {delivered.length > 0 && (
        <>
          <div className="task-section-title">Zugestellt</div>
          <div className="packages-list delivered">
            {delivered.map((p, i) => (
              <PackageTrackingCard key={key(p, i)} pkg={toCard(p)} />
            ))}
          </div>
        </>
      )}
      {data?.updatedAt && (
        <p className="settings-footnote" style={{ textAlign: "left" }}>
          Stand {formatRelativeTime(data.updatedAt)} · aus den Versandmails, die {data.packages[0]?.botLabel || "dein Bot"} prüft.
        </p>
      )}
    </Sheet>
  );
};

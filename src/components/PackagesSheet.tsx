import React, { useEffect, useState } from "react";
import { Package, RefreshCw, X } from "lucide-react";
import { fetchPackages, type PackageEntryDto } from "../lib/hermesApi";
import { formatRelativeTime } from "../lib/format";
import { buildCarrierTrackingUrl, inferPackageProgress, type DetectedPackageCard } from "../lib/secretDetection";
import { PackageTrackingCard } from "./PackageTrackingCard";
import { Sheet } from "./Sheet";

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

/** All shipments the bots track, in one place: on their way first, delivered ones for three more days. */
export const PackagesSheet: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const [data, setData] = useState<{ packages: PackageEntryDto[]; updatedAt: number | null } | null>(null);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setError(false);
    void fetchPackages()
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open, reload]);

  const onTheWay = (data?.packages || []).filter((p) => !p.delivered);
  const delivered = (data?.packages || []).filter((p) => p.delivered);
  const key = (p: PackageEntryDto, i: number) => `${p.bot}-${p.trackingNumber || p.orderNumber || p.product}-${i}`;

  return (
    <Sheet open={open} onClose={onClose}>
      <div className="sheet-header">
        <h2 className="sheet-title">Pakete</h2>
        <div style={{ display: "flex", gap: 6 }}>
          <button type="button" className="icon-btn ghost" aria-label="Aktualisieren" onClick={() => setReload((n) => n + 1)}>
            <RefreshCw size={17} />
          </button>
          <button type="button" className="icon-btn ghost" aria-label="Schließen" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
      </div>

      {error && <p className="settings-hint">Pakete konnten nicht geladen werden.</p>}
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

import React, { useState } from "react";
import { ChevronDown } from "lucide-react";

interface SettingsSectionProps {
  icon: React.ReactNode;
  title: string;
  /** Short state on the right of the closed row ("Aktiv", "OK", …). */
  status?: string;
  statusTone?: "ok" | "warn" | "err" | "";
  defaultOpen?: boolean;
  children: React.ReactNode;
}

/** A settings row that unfolds smoothly: icon, title and one short state while closed. */
export const SettingsSection: React.FC<SettingsSectionProps> = ({
  icon,
  title,
  status,
  statusTone = "",
  defaultOpen = false,
  children,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={`settings-section${open ? " open" : ""}`}>
      <button
        type="button"
        className="settings-section-head"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="settings-section-icon">{icon}</span>
        <span className="settings-section-title">{title}</span>
        {status && <span className={`settings-section-status ${statusTone}`}>{status}</span>}
        <ChevronDown className="settings-section-chevron" size={18} />
      </button>
      <div className="settings-section-body" inert={!open}>
        <div className="settings-section-inner">{children}</div>
      </div>
    </section>
  );
};

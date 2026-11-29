import React from "react";
import { ChevronRight } from "lucide-react";

/** A calm, grouped list: small caps title, one rounded surface, hairlines between rows. */
export const UiGroup: React.FC<{ title?: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="ui-group-wrap">
    {title && <div className="ui-group-title">{title}</div>}
    <div className="ui-group">{children}</div>
  </section>
);

interface UiRowProps {
  icon?: React.ReactNode;
  label: string;
  /** Short value on the right ("Aktiv", "gpt-6.1"). */
  value?: string;
  onClick?: () => void;
  chevron?: boolean;
  tone?: "default" | "danger";
  disabled?: boolean;
}

export const UiRow: React.FC<UiRowProps> = ({ icon, label, value, onClick, chevron = true, tone = "default", disabled }) => (
  <button
    type="button"
    className={`ui-row${tone === "danger" ? " danger" : ""}`}
    onClick={onClick}
    disabled={disabled || !onClick}
  >
    {icon && <span className="ui-row-icon">{icon}</span>}
    <span className="ui-row-label">{label}</span>
    {value && <span className="ui-row-value">{value}</span>}
    {onClick && chevron && <ChevronRight size={16} className="ui-row-chevron" />}
  </button>
);

interface UiSwitchRowProps {
  icon?: React.ReactNode;
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
}

export const UiSwitchRow: React.FC<UiSwitchRowProps> = ({ icon, label, hint, checked, disabled, onChange }) => (
  <div className="ui-row ui-row-static">
    {icon && <span className="ui-row-icon">{icon}</span>}
    <span className="ui-row-label">
      {label}
      {hint && <span className="ui-row-hint">{hint}</span>}
    </span>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`push-toggle-switch ${checked ? "on" : ""}`}
      onClick={onChange}
    >
      <span className="push-toggle-knob" />
    </button>
  </div>
);

/** Extra content under a row (an unfolded form, details). */
export const UiRowExtra: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="ui-row-extra">{children}</div>
);

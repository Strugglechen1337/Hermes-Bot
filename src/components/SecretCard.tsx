import React, { useEffect, useState } from "react";
import { Eye, EyeOff, KeyRound, Lock, X } from "lucide-react";
import { fetchOnePasswordReady, saveProfileSecret } from "../lib/hermesApi";
import { ONE_PASSWORD_KEY, isOnePasswordToken, keyFromPurpose } from "../lib/secretAsk";
import { isPlaintextFormFieldKey, type DetectedSecretRequest } from "../lib/secretDetection";

export interface SecretSaveResult {
  sharedWith: string[];
  shareFailed: string[];
}

interface SecretCardProps {
  profileName: string;
  botLabel: string;
  formTitle?: string;
  /** What the bot asked for. Without it the user hands something over unasked and only says what it is for. */
  fields?: DetectedSecretRequest[];
  /** Name given with `/secret NAME`. */
  initialKey?: string;
  onSaved: (savedKeys: string[], result: SecretSaveResult) => void;
  /** The user points the bot to 1Password instead of typing. */
  onLookUp?: () => void;
  onClose: () => void;
}

/** One question, one field, one button: where the value is stored is the app's business. */
export const SecretCard: React.FC<SecretCardProps> = ({
  profileName,
  botLabel,
  formTitle,
  fields,
  initialKey = "",
  onSaved,
  onLookUp,
  onClose,
}) => {
  const asked = fields?.length ? fields : null;
  const [purpose, setPurpose] = useState(initialKey);
  const [values, setValues] = useState<Record<string, string>>({});
  const [flipped, setFlipped] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canAskOnePassword = Boolean(asked && onLookUp);
  const [onePassword, setOnePassword] = useState(false);
  useEffect(() => {
    if (!canAskOnePassword) return;
    let live = true;
    fetchOnePasswordReady().then((ready) => live && setOnePassword(ready), () => {});
    return () => void (live = false);
  }, [canAskOnePassword]);

  const rows = asked ?? [{ keyName: "", prompt: "Passwort, PIN oder Schlüssel", explicit: true }];
  const single = rows.length === 1;
  const tokenGiven = !asked && isOnePasswordToken(values[""] || "");
  const complete = rows.every((r) => (values[r.keyName] || "").trim()) && (asked || tokenGiven || purpose.trim());

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (saving || !complete) return;
    const ownKey = asked ? "" : tokenGiven ? ONE_PASSWORD_KEY : keyFromPurpose(purpose);
    if (!asked && !ownKey) {
      setError("Bitte kurz schreiben, wofür es ist, z. B. Router.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const keys: string[] = [];
      const sharedWith = new Set<string>();
      const shareFailed = new Set<string>();
      for (const row of rows) {
        const key = row.keyName || ownKey;
        // A guessed name (SERVICE_PASSWORD) could mean something else for another bot, so it stays with this one.
        const res = await saveProfileSecret(profileName, key, values[row.keyName], row.explicit);
        keys.push(key);
        res.sharedWith?.forEach((n) => sharedWith.add(n));
        res.shareFailed?.forEach((n) => shareFailed.add(n));
      }
      setValues({});
      onSaved(keys, { sharedWith: [...sharedWith], shareFailed: [...shareFailed] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Das hat nicht geklappt. Bitte noch einmal versuchen.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="prompt-card secret secret-card" onSubmit={(e) => void handleSave(e)} autoComplete="off">
      <div className="secret-card-head">
        <span className="secret-card-icon" aria-hidden="true"><Lock size={17} /></span>
        <div className="secret-card-title">
          <strong>{asked ? `${botLabel} braucht Zugang` : `${botLabel} etwas geben`}</strong>
          {asked && (single ? rows[0].prompt : formTitle) ? <span>{single ? rows[0].prompt : formTitle}</span> : null}
        </div>
        <button type="button" className="prompt-card-dismiss" aria-label="Schließen" disabled={saving} onClick={onClose}>
          <X size={15} />
        </button>
      </div>

      <div className="secret-card-fields">
        {!asked && (
          <input
            className="prompt-input"
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
            placeholder="Wofür? z. B. Router"
            aria-label="Wofür ist es?"
            autoComplete="off"
            disabled={saving}
          />
        )}
        {rows.map((row) => {
          const plain = isPlaintextFormFieldKey(row.keyName);
          const visible = Boolean(flipped[row.keyName]) !== plain;
          const label = row.prompt || row.keyName;
          return (
            <div key={row.keyName || "value"} className="secret-input-wrap">
              <input
                className="prompt-input"
                type={visible ? "text" : "password"}
                inputMode={/(?:^|_)PIN$/.test(row.keyName) ? "numeric" : undefined}
                value={values[row.keyName] || ""}
                onChange={(e) => setValues((prev) => ({ ...prev, [row.keyName]: e.target.value }))}
                placeholder={asked && single ? "Hier eingeben" : label}
                aria-label={label}
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                disabled={saving}
              />
              <button
                type="button"
                className="secret-eye-btn"
                aria-label={visible ? "Verbergen" : "Anzeigen"}
                onClick={() => setFlipped((prev) => ({ ...prev, [row.keyName]: !prev[row.keyName] }))}
              >
                {visible ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          );
        })}
        {error && <div className="secret-card-error" role="alert">{error}</div>}
      </div>

      <button type="submit" className="btn primary secret-card-save" disabled={saving || !complete}>
        {saving ? "Speichere…" : "Sicher übergeben"}
      </button>
      {onePassword && (
        <button type="button" className="btn secret-card-lookup" disabled={saving} onClick={onLookUp}>
          <KeyRound size={15} /> Liegt in 1Password
        </button>
      )}
      <p className="secret-card-note">Bleibt auf deinem Server und steht nie im Chat.</p>
    </form>
  );
};

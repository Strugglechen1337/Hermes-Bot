import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  Bell,
  BellOff,
  Brain,
  Camera,
  Cpu,
  EyeOff,
  Lock,
  Mic,
  Monitor,
  Pencil,
  Pin,
  Sparkles,
  Star,
  Trash2,
  Unlock,
  Volume2,
  X,
} from "lucide-react";
import type { HermesProfile } from "../../shared/types";
import { getBotVisual } from "../lib/botTheme";
import type { WsConnectionState } from "../lib/hermesWs";
import { BotAvatar } from "./BotAvatar";
import { Sheet } from "./Sheet";
import { SettingsSection } from "./SettingsSection";
import { UiGroup, UiRow, UiSwitchRow } from "./UiList";
import { BotStyleEditor } from "./BotStyleEditor";
import { ImageGenSheet } from "./ImageGenSheet";
import { MemorySheet } from "./MemorySheet";
import { VoicePickerSheet } from "./VoicePickerSheet";
import { subscribeServerVoices, type ServerVoices } from "../lib/tts";
import { getVoiceReplySettings, setVoiceReplySettings, subscribeVoiceReplySettings } from "../lib/voiceMessages";

export interface BotManageSheetProps {
  profile: HermesProfile;
  avatarUrl: string | null;
  wsState: WsConnectionState;
  editTitle: string;
  editDesc: string;
  editSoul: string;
  loadingSoul: boolean;
  saving: boolean;
  error: string | null;
  onChangeTitle: (val: string) => void;
  onChangeDesc: (val: string) => void;
  onChangeSoul: (val: string) => void;
  onPickImage: () => void;
  /** Saves a picture generated with AI as the profile picture. */
  onGeneratedAvatar?: (image: Blob) => Promise<void>;
  onClearImage: () => void;
  onOpenModelPicker: () => void;
  onSave: (e: React.FormEvent) => void;
  /** Reload the personality text after it was changed on the server (e.g. by the style editor). */
  onReloadSoul?: () => void;
  onRequestDelete: () => void;
  isPrivate?: boolean;
  isChief?: boolean;
  isPinned?: boolean;
  pushEnabled?: boolean;
  pushGlobalEnabled?: boolean;
  /** Which shared browser the bot uses; undefined = browsers are not installed. */
  browserKind?: "none" | "research" | "shopping" | "own";
  /** Name of this bot's own browser container, when one was set up for it. */
  ownBrowserLabel?: string | null;
  onChangeBrowserKind?: (kind: "none" | "research" | "shopping" | "own") => void;
  onTogglePush?: () => void;
  onToggleChief?: () => void;
  onTogglePin?: () => void;
  onTogglePrivate?: () => Promise<void> | void;
  onRequestHide?: () => void;
  onClose: () => void;
}

export const BotManageSheet: React.FC<BotManageSheetProps> = ({
  profile,
  avatarUrl,
  wsState,
  editTitle,
  editDesc,
  editSoul,
  loadingSoul,
  saving,
  error,
  onChangeTitle,
  onChangeDesc,
  onChangeSoul,
  onPickImage,
  onGeneratedAvatar,
  onClearImage,
  onOpenModelPicker,
  onSave,
  onReloadSoul,
  onRequestDelete,
  isPrivate = false,
  isChief = false,
  isPinned = false,
  pushEnabled = true,
  pushGlobalEnabled = true,
  browserKind,
  ownBrowserLabel,
  onChangeBrowserKind,
  onTogglePush,
  onToggleChief,
  onTogglePin,
  onTogglePrivate,
  onRequestHide,
  onClose,
}) => {
  const vis = getBotVisual(profile);
  const [showAvatarGen, setShowAvatarGen] = useState(false);
  const [showMemory, setShowMemory] = useState(false);
  const [showVoice, setShowVoice] = useState(false);
  const [serverVoices, setServerVoices] = useState<ServerVoices | null>(null);
  useEffect(() => subscribeServerVoices(setServerVoices), []);
  const [voiceReplies, setVoiceReplies] = useState(() => getVoiceReplySettings(profile.name));
  useEffect(() => {
    setVoiceReplies(getVoiceReplySettings(profile.name));
    return subscribeVoiceReplySettings(() => setVoiceReplies(getVoiceReplySettings(profile.name)));
  }, [profile.name]);
  const voiceLabel = serverVoices?.available
    ? serverVoices.voices.find((v) => v.id === serverVoices.assignments[profile.name])?.label ?? "wählen"
    : "Gerätestimme";

  return (
    <>
    <Sheet
      open
      onClose={() => {
        if (!saving) onClose();
      }}
    >
      <div className="sheet-header">
        <h2 className="sheet-title">{vis.label}</h2>
        <button
          type="button"
          className="icon-btn ghost"
          aria-label="Schließen"
          disabled={saving}
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </div>

      <div className="bot-hero">
        <button
          type="button"
          className="avatar-edit-btn"
          disabled={saving || wsState !== "connected"}
          onClick={onPickImage}
          aria-label="Profilbild ändern"
        >
          <BotAvatar visual={vis} imageUrl={avatarUrl} size="lg" />
          <span className="avatar-camera-badge" style={{ width: 24, height: 24 }}>
            <Camera size={13} />
          </span>
        </button>
        <div className="bot-hero-name">{vis.label}</div>
        {editDesc.trim() && <div className="bot-hero-desc">{editDesc.trim()}</div>}
        <button type="button" className="bot-hero-model" disabled={saving} onClick={onOpenModelPicker}>
          <Cpu size={13} />
          {profile.model || "Modell wählen"}
        </button>
      </div>

      {(onToggleChief || onTogglePin || onTogglePush || isPrivate) && (
        <UiGroup title="Anzeige">
          {onToggleChief && (
            <UiSwitchRow icon={<Star size={18} />} label="Chef-Bot" checked={isChief} disabled={saving} onChange={onToggleChief} />
          )}
          {onTogglePin && (
            <UiSwitchRow icon={<Pin size={18} />} label="Oben anheften" checked={isPinned} disabled={saving} onChange={onTogglePin} />
          )}
          {onTogglePush && !isPrivate && (
            <UiSwitchRow
              icon={pushEnabled ? <Bell size={18} /> : <BellOff size={18} />}
              label="Mitteilungen"
              hint={!pushGlobalEnabled ? "Alle Mitteilungen sind im Konto aus" : undefined}
              checked={pushEnabled && pushGlobalEnabled}
              disabled={saving || !pushGlobalEnabled}
              onChange={onTogglePush}
            />
          )}
          {isPrivate && (
            <UiRow icon={<BellOff size={18} />} label="Mitteilungen" value="Privat, immer aus" />
          )}
        </UiGroup>
      )}

      {browserKind !== undefined && onChangeBrowserKind && (!isPrivate || Boolean(ownBrowserLabel)) && (
        <UiGroup title="Browser">
          <div className="ui-row ui-row-static">
            <span className="ui-row-icon">
              <Monitor size={18} />
            </span>
            <span className="ui-row-label">
              Browser dieses Bots
              <span className="ui-row-hint">
                {browserKind === "own"
                  ? `${ownBrowserLabel || "Eigener Browser"} – nur dieser Bot, mit eigenen Anmeldungen`
                  : browserKind === "shopping"
                    ? "Einkauf, mit deinen Anmeldungen"
                    : browserKind === "research"
                      ? "Recherche, nur lesen"
                      : "kein Browser"}
              </span>
            </span>
          </div>
          <div className="ui-row-extra">
            <div className="sound-seg" role="group" aria-label="Browser wählen">
              {(
                [
                  ["none", "Kein"],
                  ...(isPrivate ? [] : ([["research", "Recherche"], ["shopping", "Einkauf"]] as const)),
                  ...(ownBrowserLabel ? ([["own", "Eigener"]] as const) : []),
                ] as readonly (readonly [("none" | "research" | "shopping" | "own"), string])[]
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={browserKind === value ? "on" : ""}
                  disabled={saving}
                  onClick={() => onChangeBrowserKind(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </UiGroup>
      )}

      <UiGroup title="Gedächtnis">
        <UiRow
          icon={<Brain size={18} />}
          label="Was der Bot sich merkt"
          value="ansehen & löschen"
          onClick={() => setShowMemory(true)}
        />
      </UiGroup>

      <UiGroup title="Vorlesen">
        <UiRow
          icon={<Volume2 size={18} />}
          label="Stimme"
          value={voiceLabel}
          onClick={() => setShowVoice(true)}
        />
        <UiSwitchRow
          icon={<Mic size={18} />}
          label="Sprachnachrichten mit Stimme beantworten"
          hint="Im Chat: Mikrofon tippen, sprechen, ↑ senden"
          checked={voiceReplies.afterVoice}
          onChange={() => setVoiceReplySettings(profile.name, { ...voiceReplies, afterVoice: !voiceReplies.afterVoice })}
        />
        <UiSwitchRow
          icon={<Volume2 size={18} />}
          label="Jede Antwort vorlesen"
          checked={voiceReplies.always}
          onChange={() => setVoiceReplySettings(profile.name, { ...voiceReplies, always: !voiceReplies.always })}
        />
      </UiGroup>

      <BotStyleEditor profile={profile.name} disabled={saving} onSoulChanged={onReloadSoul} />

      <form onSubmit={onSave} className="edit-fields">
        <UiGroup title="Profil">
          <SettingsSection icon={<Pencil size={18} />} title="Name & Beschreibung">
            <div className="field">
              <label htmlFor="edit-bot-title">Rufname</label>
              <input
                id="edit-bot-title"
                className="input"
                value={editTitle}
                onChange={(e) => onChangeTitle(e.target.value)}
                placeholder="z. B. Clara"
              />
            </div>
            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="edit-bot-desc">Kurzbeschreibung</label>
              <input
                id="edit-bot-desc"
                className="input"
                value={editDesc}
                onChange={(e) => onChangeDesc(e.target.value)}
                placeholder="Rolle des Bots"
              />
            </div>
          </SettingsSection>
          <SettingsSection icon={<Sparkles size={18} />} title="Persönlichkeit">
            <div className="field" style={{ marginBottom: 0 }}>
              <textarea
                id="edit-bot-soul"
                className="textarea"
                aria-label="Persönlichkeit und Anweisungen"
                value={loadingSoul ? "Lade…" : editSoul}
                disabled={loadingSoul}
                onChange={(e) => onChangeSoul(e.target.value)}
                placeholder="Anweisungen für diesen Bot…"
              />
            </div>
          </SettingsSection>
          <UiRow
            icon={<Camera size={18} />}
            label="Profilbild ändern"
            onClick={saving || wsState !== "connected" ? undefined : onPickImage}
          />
          {onGeneratedAvatar && (
            <UiRow
              icon={<Sparkles size={18} />}
              label="Profilbild mit KI erzeugen"
              onClick={saving || wsState !== "connected" ? undefined : () => setShowAvatarGen(true)}
            />
          )}
          {avatarUrl && (
            <UiRow
              icon={<X size={18} />}
              label="Profilbild entfernen"
              onClick={saving || wsState !== "connected" ? undefined : onClearImage}
              chevron={false}
            />
          )}
        </UiGroup>

        {error && (
          <div className="notice err" style={{ marginTop: 14 }}>
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{error}</span>
          </div>
        )}

        <button type="submit" className="btn primary full" style={{ marginTop: 18 }} disabled={saving || loadingSoul}>
          {saving ? "Speichere…" : "Speichern"}
        </button>
      </form>

      <UiGroup title="Mehr">
        {!profile.is_default && onTogglePrivate && (
          <UiRow
            icon={isPrivate ? <Unlock size={18} /> : <Lock size={18} />}
            label={isPrivate ? "Aus privatem Bereich holen" : "In privaten Bereich verschieben"}
            onClick={saving ? undefined : () => void onTogglePrivate()}
          />
        )}
        {!profile.is_default ? (
          <UiRow
            icon={<Trash2 size={18} />}
            label="Bot dauerhaft löschen"
            tone="danger"
            chevron={false}
            onClick={saving ? undefined : onRequestDelete}
          />
        ) : (
          onRequestHide && (
            <UiRow
              icon={<EyeOff size={18} />}
              label="Aus meiner Liste ausblenden"
              tone="danger"
              chevron={false}
              onClick={saving ? undefined : onRequestHide}
            />
          )
        )}
      </UiGroup>
    </Sheet>
    <VoicePickerSheet open={showVoice} profile={profile.name} label={vis.label} onClose={() => setShowVoice(false)} />
    <MemorySheet open={showMemory} profile={profile.name} label={vis.label} onClose={() => setShowMemory(false)} />
    {onGeneratedAvatar && (
      <ImageGenSheet
        open={showAvatarGen}
        kind="avatar"
        title="Profilbild erzeugen"
        defaultSubject=""
        subjectLabel={`Wie soll ${vis.label} aussehen? (optional)`}
        onClose={() => setShowAvatarGen(false)}
        onPick={onGeneratedAvatar}
      />
    )}
    </>
  );
};

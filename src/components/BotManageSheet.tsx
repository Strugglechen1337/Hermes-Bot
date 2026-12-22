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
import { usePictureWindow } from "../lib/resumePoint";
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
import {
  getVoiceReplySettings,
  setVoiceReplySettings,
  subscribeVoiceReplySettings,
} from "../lib/voiceMessages";

export interface BotManageSheetProps {
  profile: HermesProfile;
  avatarUrl: string | null;
  wsState: WsConnectionState;
  editTitle: string;
  editDesc: string;
  editSoul: string;
  loadingSoul: boolean;
  dirty: boolean;
  soulUnavailable: boolean;
  soulChanged: boolean;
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
  onSave: (e: React.FormEvent, keepOpen: boolean) => void;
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
  onChangeBrowserKind?: (
    kind: "none" | "research" | "shopping" | "own",
  ) => void;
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
  dirty,
  soulUnavailable,
  soulChanged,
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
  const [styleBusy, setStyleBusy] = useState(false);
  const [styleDirty, setStyleDirty] = useState(false);
  const [showPhoto, setShowPhoto] = useState(false);
  const canLeave = () =>
    !saving && !styleBusy &&
    (!(dirty || styleDirty) || window.confirm(
      styleDirty && dirty ? "Änderungen an Profil und Schreibstil verwerfen?"
      : styleDirty ? "Ungespeicherten Schreibstil verwerfen?"
      : "Ungespeicherte Profiländerungen verwerfen?"
    ));
  const requestClose = () => {
    if (canLeave()) onClose();
  };
  const [showAvatarGen, setShowAvatarGen] = usePictureWindow(`avatar:${profile.name}`);
  const [showMemory, setShowMemory] = useState(false);
  const [showVoice, setShowVoice] = useState(false);
  const [serverVoices, setServerVoices] = useState<ServerVoices | null>(null);
  useEffect(() => subscribeServerVoices(setServerVoices), []);
  const [voiceReplies, setVoiceReplies] = useState(() =>
    getVoiceReplySettings(profile.name),
  );
  useEffect(() => {
    setVoiceReplies(getVoiceReplySettings(profile.name));
    return subscribeVoiceReplySettings(() =>
      setVoiceReplies(getVoiceReplySettings(profile.name)),
    );
  }, [profile.name]);
  const voiceLabel = serverVoices?.available
    ? (serverVoices.voices.find(
        (v) => v.id === serverVoices.assignments[profile.name],
      )?.label ?? "wählen")
    : "Gerätestimme";

  return (
    <>
      <Sheet open onClose={requestClose}>
        <div className="bot-preferences">
          <div className="sheet-header">
            <h2 className="sheet-title">Bot-Einstellungen</h2>
            <button
              type="button"
              className="icon-btn ghost"
              aria-label="Schließen"
              disabled={saving || styleBusy}
              onClick={requestClose}
            >
              <X size={20} />
            </button>
          </div>
          <div className="bot-identity">
            <button
              type="button"
              className="avatar-edit-btn"
              disabled={saving || wsState !== "connected"}
              onClick={() => setShowPhoto((v) => !v)}
              aria-expanded={showPhoto}
              aria-label="Profilbild ändern"
            >
              <BotAvatar visual={vis} imageUrl={avatarUrl} size="lg" />
              <span className="avatar-camera-badge">
                <Camera size={13} />
              </span>
            </button>
            <div>
              <strong>{vis.label}</strong>
              {editDesc.trim() && <p>{editDesc.trim()}</p>}
              <button
                type="button"
                className="bot-hero-model"
                disabled={saving}
                onClick={() => {
                  if (canLeave()) onOpenModelPicker();
                }}
              >
                <Cpu size={14} />
                <span>{profile.model || "Modell wählen"}</span>
                <Pencil size={12} />
              </button>
            </div>
          </div>
          {showPhoto && (
            <UiGroup>
              <UiRow
                icon={<Camera size={18} />}
                label="Foto auswählen"
                onClick={
                  saving || wsState !== "connected" ? undefined : onPickImage
                }
              />
              {onGeneratedAvatar && (
                <UiRow
                  icon={<Sparkles size={18} />}
                  label="Profilbild mit KI erzeugen"
                  onClick={
                    saving || wsState !== "connected"
                      ? undefined
                      : () => setShowAvatarGen(true)
                  }
                />
              )}
              {avatarUrl && (
                <UiRow
                  icon={<X size={18} />}
                  label="Profilbild entfernen"
                  onClick={
                    saving || wsState !== "connected" ? undefined : onClearImage
                  }
                  chevron={false}
                />
              )}
            </UiGroup>
          )}
          <form onSubmit={(event) => {
            if (styleBusy) event.preventDefault();
            else onSave(event, styleDirty);
          }}>
            <UiGroup>
              <SettingsSection
                icon={<Pencil size={18} />}
                title="Name & Beschreibung"
              >
                <div className="field">
                  <label htmlFor="edit-bot-title">Rufname</label>
                  <input
                    id="edit-bot-title"
                    className="input"
                    disabled={saving}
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
                    disabled={saving}
                    value={editDesc}
                    onChange={(e) => onChangeDesc(e.target.value)}
                    placeholder="Rolle des Bots"
                  />
                </div>
              </SettingsSection>
              <SettingsSection
                icon={<Sparkles size={18} />}
                title="Persönlichkeit"
              >
                <div className="field" style={{ marginBottom: 0 }}>
                  {soulUnavailable && (
                    <p role="alert">
                      Persönlichkeit konnte nicht geladen werden.{" "}
                      <button
                        className="btn sm"
                        type="button"
                        onClick={onReloadSoul}
                      >
                        Erneut laden
                      </button>
                    </p>
                  )}
                  <textarea
                    id="edit-bot-soul"
                    className="textarea"
                    aria-label="Persönlichkeit und Anweisungen"
                    value={loadingSoul ? "Lade…" : editSoul}
                    disabled={
                      loadingSoul || soulUnavailable || saving || styleBusy
                    }
                    onChange={(e) => onChangeSoul(e.target.value)}
                    placeholder="Anweisungen für diesen Bot…"
                  />
                </div>
              </SettingsSection>
            </UiGroup>
            {error && (
              <div className="notice err" style={{ marginTop: 14 }}>
                <AlertCircle
                  size={16}
                  style={{ flexShrink: 0, marginTop: 2 }}
                />
                <span>{error}</span>
              </div>
            )}

            {dirty && (
              <button
                type="submit"
                className="btn primary full profile-save"
                disabled={saving || styleBusy}
              >
                {saving ? "Speichere…" : "Profil speichern"}
              </button>
            )}
          </form>
          <UiGroup>
            <BotStyleEditor
              profile={profile.name}
              disabled={saving || soulChanged || loadingSoul || soulUnavailable}
              onSoulChanged={onReloadSoul}
              onBusyChange={setStyleBusy}
              onDirtyChange={setStyleDirty}
              disabledReason={soulUnavailable
                ? "Zum Bearbeiten des Schreibstils bitte die Persönlichkeit erneut laden."
                : soulChanged ? "Vor einer Stiländerung bitte die Persönlichkeit speichern." : undefined}
            />
            <UiRow
              icon={<Brain size={18} />}
              label="Gedächtnis"
              onClick={() => setShowMemory(true)}
            />
            <SettingsSection
              icon={<Volume2 size={18} />}
              title="Stimme & Vorlesen"
            >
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
                onChange={() =>
                  setVoiceReplySettings(profile.name, {
                    ...voiceReplies,
                    afterVoice: !voiceReplies.afterVoice,
                  })
                }
              />
              <UiSwitchRow
                icon={<Volume2 size={18} />}
                label="Jede Antwort vorlesen"
                checked={voiceReplies.always}
                onChange={() =>
                  setVoiceReplySettings(profile.name, {
                    ...voiceReplies,
                    always: !voiceReplies.always,
                  })
                }
              />
            </SettingsSection>
          </UiGroup>
          <UiGroup>
            {(onToggleChief || onTogglePin || onTogglePush || isPrivate) && (
              <SettingsSection
                icon={<Bell size={18} />}
                title="Anzeige & Mitteilungen"
              >
                {onToggleChief && (
                  <UiSwitchRow
                    icon={<Star size={18} />}
                    label="Chef-Bot"
                    checked={isChief}
                    disabled={saving}
                    onChange={onToggleChief}
                  />
                )}
                {onTogglePin && (
                  <UiSwitchRow
                    icon={<Pin size={18} />}
                    label="Oben anheften"
                    checked={isPinned}
                    disabled={saving}
                    onChange={onTogglePin}
                  />
                )}
                {onTogglePush && !isPrivate && (
                  <UiSwitchRow
                    icon={
                      pushEnabled ? <Bell size={18} /> : <BellOff size={18} />
                    }
                    label="Mitteilungen"
                    hint={
                      !pushGlobalEnabled
                        ? "Alle Mitteilungen sind im Konto aus"
                        : undefined
                    }
                    checked={pushEnabled && pushGlobalEnabled}
                    disabled={saving || !pushGlobalEnabled}
                    onChange={onTogglePush}
                  />
                )}
                {isPrivate && (
                  <UiRow
                    icon={<BellOff size={18} />}
                    label="Mitteilungen"
                    value="Privat, immer aus"
                  />
                )}
              </SettingsSection>
            )}
            {browserKind !== undefined &&
              onChangeBrowserKind &&
              (!isPrivate || Boolean(ownBrowserLabel)) && (
                <SettingsSection
                  icon={<Monitor size={18} />}
                  title="Browser"
                  status={
                    {
                      none: "Keiner",
                      research: "Recherche",
                      shopping: "Einkauf",
                      own: "Eigener",
                    }[browserKind]
                  }
                >
                  <p className="settings-hint">
                    {browserKind === "own"
                      ? `${ownBrowserLabel || "Eigener Browser"} – nur dieser Bot, mit eigenen Anmeldungen`
                      : browserKind === "shopping"
                        ? "Einkauf, mit deinen Anmeldungen"
                        : browserKind === "research"
                          ? "Recherche, nur lesen"
                          : "kein Browser"}
                  </p>
                  <div
                    className="sound-seg"
                    role="group"
                    aria-label="Browser wählen"
                  >
                    {(
                      [
                        ["none", "Kein"],
                        ...(isPrivate
                          ? []
                          : ([
                              ["research", "Recherche"],
                              ["shopping", "Einkauf"],
                            ] as const)),
                        ...(ownBrowserLabel
                          ? ([["own", "Eigener"]] as const)
                          : []),
                      ] as readonly (readonly [
                        "none" | "research" | "shopping" | "own",
                        string,
                      ])[]
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        className={browserKind === value ? "on" : ""}
                        aria-pressed={browserKind === value}
                        disabled={saving}
                        onClick={() => onChangeBrowserKind(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </SettingsSection>
              )}
            {(!profile.is_default || onRequestHide) && (
              <SettingsSection
                icon={<Lock size={18} />}
                title="Privatsphäre & Verwaltung"
              >
                {!profile.is_default && onTogglePrivate && (
                  <UiRow
                    icon={isPrivate ? <Unlock size={18} /> : <Lock size={18} />}
                    label={
                      isPrivate
                        ? "Aus privatem Bereich holen"
                        : "In privaten Bereich verschieben"
                    }
                    onClick={
                      saving
                        ? undefined
                        : () => {
                            if (canLeave()) void onTogglePrivate();
                          }
                    }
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
                      onClick={
                        saving
                          ? undefined
                          : () => {
                              if (canLeave()) onRequestHide();
                            }
                      }
                    />
                  )
                )}
              </SettingsSection>
            )}
          </UiGroup>
        </div>
      </Sheet>
      <VoicePickerSheet
        open={showVoice}
        profile={profile.name}
        label={vis.label}
        onClose={() => setShowVoice(false)}
      />
      <MemorySheet
        open={showMemory}
        profile={profile.name}
        label={vis.label}
        onClose={() => setShowMemory(false)}
      />
      {onGeneratedAvatar && (
        <ImageGenSheet
          open={showAvatarGen}
          owner={`avatar:${profile.name}`}
          ownerName={vis.label}
          discreet={isPrivate}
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

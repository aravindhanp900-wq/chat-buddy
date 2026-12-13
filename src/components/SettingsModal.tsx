import { ShieldCheck, Trash2, Volume2, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { GEMINI_VOICES, SUPPORTED_LANGUAGES } from '../data/sampleData';
import type { GeminiVoiceName, UserSettings } from '../types/chat';

interface SettingsModalProps {
  isOpen: boolean;
  settings: UserSettings;
  onSave: (next: UserSettings) => void;
  onClearHistory: () => void;
  onClose: () => void;
}

interface AudioDeviceOption {
  deviceId: string;
  label: string;
}

export function SettingsModal({
  isOpen,
  settings,
  onSave,
  onClearHistory,
  onClose,
}: SettingsModalProps) {
  if (!isOpen) return null;

  return (
    <SettingsModalInner
      key={`${settings.volume}-${settings.voiceName}-${settings.language}`}
      settings={settings}
      onSave={onSave}
      onClearHistory={onClearHistory}
      onClose={onClose}
    />
  );
}

function SettingsModalInner({
  settings,
  onSave,
  onClearHistory,
  onClose,
}: Omit<SettingsModalProps, 'isOpen'>) {
  const [micDevices, setMicDevices] = useState<AudioDeviceOption[]>([]);
  const [volumePreview, setVolumePreview] = useState(settings.volume);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);

    if (navigator.mediaDevices?.enumerateDevices) {
      void navigator.mediaDevices
        .enumerateDevices()
        .then((devices) => {
          const inputs = devices
            .filter((d) => d.kind === 'audioinput')
            .map((d, idx) => ({
              deviceId: d.deviceId || `mic-${idx}`,
              label: d.label || `Microphone ${idx + 1}`,
            }));
          setMicDevices(inputs);
        })
        .catch(() => setMicDevices([]));
    }

    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const displayName = String(formData.get('displayName') ?? '').trim() || settings.displayName;
    const enterToSend = formData.get('enterToSend') === 'on';
    const voiceOutputEnabled = formData.get('voiceOutputEnabled') === 'on';
    const autoPlayVoice = formData.get('autoPlayVoice') === 'on';
    const voiceName = String(formData.get('voiceName') ?? settings.voiceName) as GeminiVoiceName;
    const language = String(formData.get('language') ?? settings.language);
    const preferredMicId = String(formData.get('preferredMicId') ?? settings.preferredMicId);
    const volume = Number(formData.get('volume') ?? volumePreview);

    onSave({
      ...settings,
      displayName,
      enterToSend,
      voiceOutputEnabled,
      autoPlayVoice,
      voiceName,
      language,
      preferredMicId,
      volume: Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : settings.volume,
    });
    onClose();
  };

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal-card modal-card--wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 id="settings-modal-title" className="modal-title">
            Profile &amp; Voice Settings
          </h2>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close settings"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-body">
          <div className="settings-grid">
            <label className="field-group">
              <span className="field-label">Display name</span>
              <input
                name="displayName"
                type="text"
                className="field-input"
                defaultValue={settings.displayName}
                maxLength={40}
              />
            </label>

            <label className="field-group">
              <span className="field-label">Preferred language</span>
              <select
                name="language"
                className="field-input"
                defaultValue={settings.language}
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="field-group">
              <span className="field-label">Gemini Voice</span>
              <select
                name="voiceName"
                className="field-input"
                defaultValue={settings.voiceName}
              >
                {GEMINI_VOICES.map((voice) => (
                  <option key={voice.name} value={voice.name}>
                    {voice.name} — {voice.tone}
                  </option>
                ))}
              </select>
            </label>

            <label className="field-group">
              <span className="field-label">Microphone input</span>
              <select
                name="preferredMicId"
                className="field-input"
                defaultValue={settings.preferredMicId}
              >
                <option value="default">System default microphone</option>
                {micDevices.map((mic) => (
                  <option key={mic.deviceId} value={mic.deviceId}>
                    {mic.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="field-group">
            <span className="field-label volume-label-row">
              <span>Voice playback volume</span>
              <span className="volume-percent">
                <Volume2 size={14} aria-hidden="true" />
                {Math.round(volumePreview * 100)}%
              </span>
            </span>
            <input
              name="volume"
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={volumePreview}
              onChange={(e) => setVolumePreview(Number(e.target.value))}
            />
          </label>

          <div className="checkbox-stack">
            <label className="checkbox-row">
              <input
                name="voiceOutputEnabled"
                type="checkbox"
                defaultChecked={settings.voiceOutputEnabled}
              />
              <span>Enable Gemini spoken voice output</span>
            </label>

            <label className="checkbox-row">
              <input
                name="autoPlayVoice"
                type="checkbox"
                defaultChecked={settings.autoPlayVoice}
              />
              <span>Automatically play voice replies</span>
            </label>

            <label className="checkbox-row">
              <input
                name="enterToSend"
                type="checkbox"
                defaultChecked={settings.enterToSend}
              />
              <span>Press Enter to send message (Shift+Enter for new line)</span>
            </label>
          </div>

          <div className="security-note">
            <ShieldCheck size={16} aria-hidden="true" />
            <span>
              Permanent Gemini API keys stay server-side in <code>.env</code>. Voice Mode uses
              short-lived ephemeral tokens minted via <code>/api/live-token</code>.
            </span>
          </div>

          <div className="modal-actions">
            <button
              type="button"
              className="danger-outline-btn"
              onClick={() => {
                onClearHistory();
                onClose();
              }}
            >
              <Trash2 size={15} aria-hidden="true" />
              <span>Clear chat history</span>
            </button>

            <div className="modal-actions__right">
              <button type="button" className="secondary-btn" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="primary-btn">
                Save changes
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

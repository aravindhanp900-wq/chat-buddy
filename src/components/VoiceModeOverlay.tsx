import {
  ArrowLeft,
  Mic,
  MicOff,
  Pause,
  PhoneOff,
  Play,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { LiveConnectionState } from '../services/geminiLiveService';
import type { GeminiVoiceName, VoiceOrbState, VoiceTranscriptEntry } from '../types/chat';

interface VoiceModeOverlayProps {
  isOpen: boolean;
  connectionState: LiveConnectionState;
  connectionDetail?: string;
  orbState: VoiceOrbState;
  audioLevel: number;
  isMicMuted: boolean;
  playbackState: { isPlaying: boolean; isPaused: boolean };
  voiceOutputEnabled: boolean;
  volume: number;
  voiceName: GeminiVoiceName;
  language: string;
  transcripts: VoiceTranscriptEntry[];
  errorMessage: string | null;
  onToggleMute: () => void;
  onTogglePlayPause: () => void;
  onStopSpeaking: () => void;
  onChangeVolume: (next: number) => void;
  onEndConversation: () => void;
  onReturnToTextChat: () => void;
}

function getStateLabel(
  connectionState: LiveConnectionState,
  orbState: VoiceOrbState,
  isMicMuted: boolean,
): string {
  if (connectionState === 'connecting') return 'Connecting to Gemini Live…';
  if (connectionState === 'reconnecting') return 'Reconnecting voice session…';
  if (connectionState === 'error') return 'Voice session paused';
  if (orbState === 'speaking') return 'Gemini is speaking';
  if (orbState === 'processing') return 'Thinking…';
  if (isMicMuted) return 'Microphone muted';
  if (orbState === 'listening') return 'Listening to you…';
  return 'Ready to talk';
}

export function VoiceModeOverlay({
  isOpen,
  connectionState,
  connectionDetail,
  orbState,
  audioLevel,
  isMicMuted,
  playbackState,
  voiceOutputEnabled,
  volume,
  voiceName,
  language,
  transcripts,
  errorMessage,
  onToggleMute,
  onTogglePlayPause,
  onStopSpeaking,
  onChangeVolume,
  onEndConversation,
  onReturnToTextChat,
}: VoiceModeOverlayProps) {
  const transcriptEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [transcripts.length]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onReturnToTextChat();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onReturnToTextChat]);

  if (!isOpen) return null;

  const statusText = getStateLabel(connectionState, orbState, isMicMuted);
  const clampedLevel = Math.max(0, Math.min(1, audioLevel));
  const orbScale = 1 + clampedLevel * 0.14;

  return (
    <div
      className="voice-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Gemini Live Voice Assistant Mode"
    >
      <div className="voice-overlay__ambient" aria-hidden="true" />

      <header className="voice-overlay__header">
        <button
          type="button"
          className="voice-pill-btn"
          onClick={onReturnToTextChat}
        >
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Return to text chat</span>
        </button>

        <div className="voice-header-meta">
          <span className={`voice-conn-pill voice-conn-pill--${connectionState}`}>
            <span className="voice-conn-dot" aria-hidden="true" />
            <span>
              {connectionDetail ||
                (connectionState === 'connected'
                  ? `Live • ${voiceName} (${language})`
                  : connectionState)}
            </span>
          </span>
        </div>
      </header>

      <div className="voice-overlay__stage">
        <div className="voice-orb-section">
          <div
            className={`voice-orb-wrap voice-orb-wrap--${orbState}`}
            style={{ ['--voice-scale' as string]: orbScale.toFixed(3) }}
          >
            <div className="voice-orb-wave voice-orb-wave--outer" aria-hidden="true" />
            <div className="voice-orb-wave voice-orb-wave--mid" aria-hidden="true" />
            <div className="voice-orb" aria-hidden="true">
              <div className="voice-orb__sheen" />
            </div>
          </div>

          <div className="voice-state-pills" role="status" aria-live="polite">
            <span
              className={`voice-status-badge voice-status-badge--${orbState}`}
            >
              {statusText}
            </span>
            <span className={`voice-mic-badge ${isMicMuted ? 'voice-mic-badge--muted' : ''}`}>
              {isMicMuted ? <MicOff size={13} aria-hidden="true" /> : <Mic size={13} aria-hidden="true" />}
              <span>{isMicMuted ? 'Mic Muted' : 'Mic On'}</span>
            </span>
          </div>

          <div className="voice-indicators" aria-label="Voice activity indicators">
            <span className={`indicator-chip ${orbState === 'listening' ? 'indicator-chip--active' : ''}`}>
              Listening
            </span>
            <span className={`indicator-chip ${orbState === 'processing' ? 'indicator-chip--active' : ''}`}>
              Thinking
            </span>
            <span className={`indicator-chip ${orbState === 'speaking' ? 'indicator-chip--active' : ''}`}>
              Speaking
            </span>
          </div>

          {errorMessage && (
            <div className="voice-error-banner" role="alert">
              {errorMessage}
            </div>
          )}
        </div>

        <section className="voice-transcript-panel" aria-label="Live conversation transcript">
          <div className="voice-transcript-panel__header">
            <span>Live Transcript</span>
            <span className="voice-transcript-panel__hint">
              Speak naturally — interrupt anytime
            </span>
          </div>

          <div className="voice-transcript-scroll">
            {transcripts.length === 0 ? (
              <p className="voice-transcript-empty">
                Start speaking and your conversation with Gemini will appear here in real time.
              </p>
            ) : (
              transcripts.map((item) => (
                <div
                  key={item.id}
                  className={`vt-row ${item.role === 'user' ? 'vt-row--user' : 'vt-row--assistant'}`}
                >
                  <span className="vt-role">
                    {item.role === 'user' ? 'You' : 'ChatBuddy'}
                  </span>
                  <div className={`vt-bubble ${!item.isFinal ? 'vt-bubble--interim' : ''}`}>
                    {item.text}
                  </div>
                </div>
              ))
            )}
            <div ref={transcriptEndRef} />
          </div>
        </section>
      </div>

      <footer className="voice-overlay__controls">
        <div className="voice-playback-group">
          <button
            type="button"
            className="voice-ctrl-btn"
            onClick={onTogglePlayPause}
            disabled={!voiceOutputEnabled || (!playbackState.isPlaying && !playbackState.isPaused)}
            aria-label={playbackState.isPaused ? 'Resume voice playback' : 'Pause voice playback'}
            title={playbackState.isPaused ? 'Resume playback' : 'Pause playback'}
          >
            {playbackState.isPaused ? <Play size={17} /> : <Pause size={17} />}
            <span>{playbackState.isPaused ? 'Resume' : 'Pause'}</span>
          </button>

          <button
            type="button"
            className="voice-ctrl-btn"
            onClick={onStopSpeaking}
            disabled={!playbackState.isPlaying && !playbackState.isPaused}
            aria-label="Stop speaking"
            title="Stop speaking"
          >
            <Square size={15} />
            <span>Stop</span>
          </button>

          <label className="voice-volume-control" aria-label="Voice volume">
            {volume === 0 || !voiceOutputEnabled ? (
              <VolumeX size={16} aria-hidden="true" />
            ) : (
              <Volume2 size={16} aria-hidden="true" />
            )}
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={voiceOutputEnabled ? volume : 0}
              onChange={(e) => onChangeVolume(Number(e.target.value))}
              aria-label="Playback volume"
            />
          </label>
        </div>

        <div className="voice-primary-actions">
          <button
            type="button"
            className={`voice-action-btn ${isMicMuted ? 'voice-action-btn--muted' : 'voice-action-btn--mic'}`}
            onClick={onToggleMute}
            aria-pressed={isMicMuted}
          >
            {isMicMuted ? <MicOff size={18} aria-hidden="true" /> : <Mic size={18} aria-hidden="true" />}
            <span>{isMicMuted ? 'Unmute Mic' : 'Mute Mic'}</span>
          </button>

          <button
            type="button"
            className="voice-action-btn voice-action-btn--end"
            onClick={onEndConversation}
          >
            <PhoneOff size={18} aria-hidden="true" />
            <span>End Conversation</span>
          </button>
        </div>
      </footer>
    </div>
  );
}

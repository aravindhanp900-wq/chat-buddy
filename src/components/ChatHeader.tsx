import { AudioLines, Menu, Pause, Play, Sparkles, Square, SquarePen } from 'lucide-react';
import { HeaderBrandLogo } from './HeaderBrandLogo';

interface ChatHeaderProps {
  title: string;
  logoUrl?: string | null;
  apiConfigured: boolean | null;
  playbackState: { isPlaying: boolean; isPaused: boolean };
  onOpenSidebar: () => void;
  onNewChat: () => void;
  onOpenVoiceMode: () => void;
  onTogglePlayPause: () => void;
  onStopSpeaking: () => void;
}

export function ChatHeader({
  title,
  logoUrl,
  apiConfigured,
  playbackState,
  onOpenSidebar,
  onNewChat,
  onOpenVoiceMode,
  onTogglePlayPause,
  onStopSpeaking,
}: ChatHeaderProps) {
  const showPlaybackControls = playbackState.isPlaying || playbackState.isPaused;

  return (
    <header className="chat-header">
      <div className="chat-header__left">
        <button
          type="button"
          className="icon-btn mobile-only"
          onClick={onOpenSidebar}
          aria-label="Open navigation menu"
        >
          <Menu size={20} />
        </button>

        <HeaderBrandLogo logoUrl={logoUrl} size={34} />

        <div className="chat-header__title-group">
          <h2 className="chat-header__title">{title || 'New conversation'}</h2>
          <span
            className={`status-pill ${apiConfigured === false ? 'status-pill--warn' : ''}`}
            title={
              apiConfigured === false
                ? 'Set GEMINI_API_KEY in server .env to enable live responses'
                : 'Connected to Google Gemini server proxy'
            }
          >
            <Sparkles size={12} aria-hidden="true" />
            <span>{apiConfigured === false ? 'Key Needed' : 'Gemini Live'}</span>
          </span>
        </div>
      </div>

      <div className="chat-header__right">
        {showPlaybackControls && (
          <div className="header-audio-controls" aria-label="Voice output playback controls">
            <button
              type="button"
              className="header-audio-btn"
              onClick={onTogglePlayPause}
              aria-label={playbackState.isPaused ? 'Resume voice reply' : 'Pause voice reply'}
              title={playbackState.isPaused ? 'Resume' : 'Pause'}
            >
              {playbackState.isPaused ? <Play size={14} /> : <Pause size={14} />}
            </button>
            <button
              type="button"
              className="header-audio-btn"
              onClick={onStopSpeaking}
              aria-label="Stop speaking"
              title="Stop speaking"
            >
              <Square size={13} />
            </button>
          </div>
        )}

        <button
          type="button"
          className="voice-mode-header-btn"
          onClick={onOpenVoiceMode}
          aria-label="Open Voice Assistant Mode"
        >
          <AudioLines size={15} aria-hidden="true" />
          <span>Voice Mode</span>
        </button>

        <button
          type="button"
          className="icon-btn mobile-only"
          onClick={onNewChat}
          aria-label="Start new chat"
          title="New chat"
        >
          <SquarePen size={18} />
        </button>
      </div>
    </header>
  );
}

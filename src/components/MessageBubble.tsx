import { Bot, Check, Copy, Paperclip, Square, Volume2 } from 'lucide-react';
import { useState } from 'react';
import type { Message } from '../types/chat';
import { formatFileSize, renderFormattedMessage } from '../utils/formatText';

interface MessageBubbleProps {
  message: Message;
  isSpeakingThis?: boolean;
  voiceOutputEnabled?: boolean;
  onSpeakMessage?: (message: Message) => void;
  onStopSpeaking?: () => void;
}

export function MessageBubble({
  message,
  isSpeakingThis = false,
  voiceOutputEnabled = true,
  onSpeakMessage,
  onStopSpeaking,
}: MessageBubbleProps) {
  const [copied, setCopied] = useState(false);
  const isUser = message.role === 'user';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  };

  return (
    <article
      className={`message-row ${isUser ? 'message-row--user' : 'message-row--assistant'}`}
      aria-label={isUser ? 'Your message' : 'ChatBuddy reply'}
    >
      {!isUser && (
        <div className="assistant-avatar" aria-hidden="true">
          <Bot size={16} />
        </div>
      )}

      <div className="message-content-wrap">
        <div className={`bubble ${isUser ? 'bubble--user' : 'bubble--assistant'}`}>
          {message.attachments && message.attachments.length > 0 && (
            <div className="bubble-attachments" aria-label="Attached files">
              {message.attachments.map((file) => (
                <span key={file.id} className="bubble-attachment-chip">
                  <Paperclip size={12} aria-hidden="true" />
                  <span className="bubble-attachment-chip__name">{file.name}</span>
                  <span className="bubble-attachment-chip__size">({formatFileSize(file.size)})</span>
                </span>
              ))}
            </div>
          )}

          <div className="bubble-text">{renderFormattedMessage(message.content)}</div>
        </div>

        <div className={`message-meta ${isUser ? 'message-meta--user' : ''}`}>
          <span className="message-time">
            {message.timestamp}
            {message.viaVoice ? ' • Voice' : ''}
          </span>
          {!isUser && (
            <>
              <button
                type="button"
                className="copy-btn"
                onClick={handleCopy}
                aria-label={copied ? 'Copied reply' : 'Copy reply'}
                title={copied ? 'Copied!' : 'Copy reply'}
              >
                {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>

              {voiceOutputEnabled && onSpeakMessage && (
                <button
                  type="button"
                  className={`copy-btn ${isSpeakingThis ? 'copy-btn--active' : ''}`}
                  onClick={() => (isSpeakingThis ? onStopSpeaking?.() : onSpeakMessage(message))}
                  aria-label={isSpeakingThis ? 'Stop speaking reply' : 'Listen to reply'}
                  title={isSpeakingThis ? 'Stop speaking' : 'Listen with Gemini voice'}
                >
                  {isSpeakingThis ? (
                    <Square size={12} aria-hidden="true" />
                  ) : (
                    <Volume2 size={13} aria-hidden="true" />
                  )}
                  <span>{isSpeakingThis ? 'Stop' : 'Listen'}</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </article>
  );
}

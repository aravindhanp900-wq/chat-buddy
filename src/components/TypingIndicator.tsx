import { Bot } from 'lucide-react';

export function TypingIndicator() {
  return (
    <div className="message-row message-row--assistant" role="status" aria-live="polite" aria-label="ChatBuddy is typing">
      <div className="assistant-avatar" aria-hidden="true">
        <Bot size={16} />
      </div>
      <div className="bubble bubble--assistant bubble--typing">
        <span className="typing-dots" aria-hidden="true">
          <span className="typing-dot" />
          <span className="typing-dot" />
          <span className="typing-dot" />
        </span>
        <span className="sr-only">ChatBuddy is preparing a reply…</span>
      </div>
    </div>
  );
}

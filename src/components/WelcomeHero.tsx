import { Compass, Lightbulb, PenLine, Sparkles } from 'lucide-react';
import type { SuggestionItem } from '../types/chat';

interface WelcomeHeroProps {
  suggestions: SuggestionItem[];
  onSelectSuggestion: (prompt: string) => void;
  compact?: boolean;
}

function SuggestionIcon({ icon }: { icon: SuggestionItem['icon'] }) {
  switch (icon) {
    case 'lightbulb':
      return <Lightbulb size={18} aria-hidden="true" />;
    case 'pen':
      return <PenLine size={18} aria-hidden="true" />;
    case 'sparkles':
      return <Sparkles size={18} aria-hidden="true" />;
    case 'compass':
      return <Compass size={18} aria-hidden="true" />;
  }
}

export function WelcomeHero({ suggestions, onSelectSuggestion, compact = false }: WelcomeHeroProps) {
  return (
    <section
      className={`welcome-hero ${compact ? 'welcome-hero--compact' : ''}`}
      aria-labelledby="welcome-heading"
    >
      {!compact && (
        <div className="welcome-hero__badge" aria-hidden="true">
          <Sparkles size={24} />
        </div>
      )}

      <div className="welcome-hero__intro">
        <h1 id="welcome-heading" className="welcome-hero__title">
          Hi! How can I help you today?
        </h1>
        <p className="welcome-hero__subtitle">
          Pick a prompt below or type your own question to get started.
        </p>
      </div>

      <div className="suggestion-grid" role="list" aria-label="Suggested prompts">
        {suggestions.map((item) => (
          <button
            key={item.id}
            type="button"
            role="listitem"
            className="suggestion-card"
            onClick={() => onSelectSuggestion(item.prompt)}
          >
            <span className="suggestion-card__icon">
              <SuggestionIcon icon={item.icon} />
            </span>
            <span className="suggestion-card__body">
              <span className="suggestion-card__title">{item.title}</span>
              {!compact && (
                <span className="suggestion-card__desc">{item.description}</span>
              )}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

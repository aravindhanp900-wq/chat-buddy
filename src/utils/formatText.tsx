import type { ReactNode } from 'react';

export function formatCurrentTime(): string {
  return new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Safely renders lightweight markdown-like formatting (paragraphs, bullet lines,
 * bold, italic, and inline code) without using dangerouslySetInnerHTML.
 */
export function renderFormattedMessage(content: string): ReactNode {
  const blocks = content.split(/\n\n+/);

  return blocks.map((block, blockIdx) => {
    const lines = block.split('\n');
    const isBulletList = lines.every((line) => line.trim().startsWith('• ') || line.trim().startsWith('- '));

    if (isBulletList) {
      return (
        <ul className="msg-list" key={`block-${blockIdx}`}>
          {lines.map((line, lineIdx) => {
            const cleaned = line.trim().replace(/^(?:•|-)\s+/, '');
            return <li key={`li-${blockIdx}-${lineIdx}`}>{renderInlineTokens(cleaned)}</li>;
          })}
        </ul>
      );
    }

    return (
      <p className="msg-paragraph" key={`block-${blockIdx}`}>
        {lines.map((line, lineIdx) => (
          <span key={`line-${blockIdx}-${lineIdx}`}>
            {lineIdx > 0 && <br />}
            {renderInlineTokens(line)}
          </span>
        ))}
      </p>
    );
  });
}

function renderInlineTokens(text: string): ReactNode[] {
  const tokenPattern = /(\*\*[^*]+\*\*|`[^`]+`|_[^_]+_|\*[^*]+\*)/g;
  const parts = text.split(tokenPattern);

  return parts.map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={index}>{renderInlineTokens(part.slice(2, -2))}</strong>;
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code className="msg-inline-code" key={index}>
          {part.slice(1, -1)}
        </code>
      );
    }
    if (
      ((part.startsWith('_') && part.endsWith('_')) ||
        (part.startsWith('*') && part.endsWith('*'))) &&
      part.length > 2
    ) {
      return <em key={index}>{renderInlineTokens(part.slice(1, -1))}</em>;
    }
    return part;
  });
}

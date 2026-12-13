import { MessageSquare, Plus, Settings, Trash2, X } from 'lucide-react';
import type { Conversation, UserSettings } from '../types/chat';
import { HeaderBrandLogo } from './HeaderBrandLogo';

interface SidebarProps {
  conversations: Conversation[];
  activeConversationId: string | null;
  isOpenMobile: boolean;
  settings: UserSettings;
  onSelectConversation: (id: string) => void;
  onNewChat: () => void;
  onDeleteConversation: (id: string) => void;
  onCloseMobile: () => void;
  onOpenSettings: () => void;
}

export function Sidebar({
  conversations,
  activeConversationId,
  isOpenMobile,
  settings,
  onSelectConversation,
  onNewChat,
  onDeleteConversation,
  onCloseMobile,
  onOpenSettings,
}: SidebarProps) {
  const initials = settings.displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'CB';

  return (
    <>
      {isOpenMobile && (
        <div
          className="sidebar-backdrop"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={`sidebar ${isOpenMobile ? 'sidebar--open' : ''}`}
        aria-label="Chat navigation and history"
      >
        <div className="sidebar__top">
          <div className="sidebar__brand-row">
            <div className="brand-lockup">
              <HeaderBrandLogo size={28} />
              <span className="brand-name">ChatBuddy</span>
            </div>

            <button
              type="button"
              className="icon-btn mobile-only"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
            >
              <X size={18} />
            </button>
          </div>

          <button
            type="button"
            className="new-chat-btn"
            onClick={() => {
              onNewChat();
              onCloseMobile();
            }}
          >
            <Plus size={18} aria-hidden="true" />
            <span>New chat</span>
          </button>
        </div>

        <div className="sidebar__history">
          <div className="sidebar__section-label">Recent chats</div>

          {conversations.length === 0 ? (
            <p className="sidebar__empty">No recent chats yet. Start a conversation!</p>
          ) : (
            <ul className="history-list" aria-label="Recent chat history">
              {conversations.map((conv) => {
                const isActive = conv.id === activeConversationId;
                return (
                  <li key={conv.id} className="history-item-wrap">
                    <button
                      type="button"
                      className={`history-item ${isActive ? 'history-item--active' : ''}`}
                      onClick={() => {
                        onSelectConversation(conv.id);
                        onCloseMobile();
                      }}
                      aria-current={isActive ? 'page' : undefined}
                    >
                      <MessageSquare size={15} className="history-item__icon" aria-hidden="true" />
                      <span className="history-item__text">
                        <span className="history-item__title">{conv.title}</span>
                        <span className="history-item__time">{conv.updatedAt}</span>
                      </span>
                    </button>

                    <button
                      type="button"
                      className="history-delete-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteConversation(conv.id);
                      }}
                      aria-label={`Delete conversation ${conv.title}`}
                      title="Delete chat"
                    >
                      <Trash2 size={14} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="sidebar__footer">
          <button
            type="button"
            className="profile-btn"
            onClick={onOpenSettings}
            aria-label="Open profile and settings"
          >
            <span className="profile-avatar" aria-hidden="true">
              {initials}
            </span>
            <span className="profile-meta">
              <span className="profile-name">{settings.displayName}</span>
              <span className="profile-role">{settings.roleLabel}</span>
            </span>
            <Settings size={16} className="profile-settings-icon" aria-hidden="true" />
          </button>
        </div>
      </aside>
    </>
  );
}

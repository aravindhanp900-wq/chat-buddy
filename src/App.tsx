import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './App.css';
import { PcmAudioPlayer } from './audio/pcmPlayer';
import { ChatHeader } from './components/ChatHeader';
import { ChatInput } from './components/ChatInput';
import { MessageBubble } from './components/MessageBubble';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { TypingIndicator } from './components/TypingIndicator';
import { VoiceModeOverlay } from './components/VoiceModeOverlay';
import { WelcomeHero } from './components/WelcomeHero';
import { DEFAULT_SETTINGS, INITIAL_CONVERSATIONS, SUGGESTION_CARDS } from './data/sampleData';
import { fetchApiHealth, sendGeminiChat } from './services/chatService';
import {
  GeminiLiveVoiceClient,
  speakAssistantTextWithGemini,
  type LiveConnectionState,
} from './services/geminiLiveService';
import type {
  Attachment,
  Conversation,
  Message,
  UserSettings,
  VoiceOrbState,
  VoiceTranscriptEntry,
} from './types/chat';
import { formatCurrentTime } from './utils/formatText';

const STORAGE_CONVS_KEY = 'chatbuddy.conversations.v1';
const STORAGE_SETTINGS_KEY = 'chatbuddy.settings.v1';

function buildTitleFromPrompt(prompt: string): string {
  const cleaned = prompt.trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'Voice conversation';
  if (cleaned.length <= 36) return cleaned;
  return `${cleaned.slice(0, 35)}…`;
}

function loadStoredConversations(): Conversation[] {
  try {
    const raw = localStorage.getItem(STORAGE_CONVS_KEY);
    if (!raw) return INITIAL_CONVERSATIONS;
    const parsed = JSON.parse(raw) as Conversation[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : INITIAL_CONVERSATIONS;
  } catch {
    return INITIAL_CONVERSATIONS;
  }
}

function loadStoredSettings(): UserSettings {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<UserSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function App() {
  const [conversations, setConversations] = useState<Conversation[]>(loadStoredConversations);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(
    () => loadStoredConversations()[0]?.id ?? null,
  );
  const [typingConversationId, setTypingConversationId] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<UserSettings>(loadStoredSettings);
  const [apiConfigured, setApiConfigured] = useState<boolean | null>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);

  // Voice Mode & Playback State
  const [isVoiceModeOpen, setIsVoiceModeOpen] = useState(false);
  const [liveConnState, setLiveConnState] = useState<LiveConnectionState>('disconnected');
  const [liveConnDetail, setLiveConnDetail] = useState<string | undefined>(undefined);
  const [orbState, setOrbState] = useState<VoiceOrbState>('idle');
  const [audioLevel, setAudioLevel] = useState(0);
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [voiceTranscripts, setVoiceTranscripts] = useState<VoiceTranscriptEntry[]>([]);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [livePlaybackState, setLivePlaybackState] = useState({ isPlaying: false, isPaused: false });
  const [textPlaybackState, setTextPlaybackState] = useState({ isPlaying: false, isPaused: false });
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const speakAbortRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const shouldAutoScrollRef = useRef(false);

  const liveClientRef = useRef<GeminiLiveVoiceClient | null>(null);
  const textPlayerRef = useRef<PcmAudioPlayer | null>(null);
  const voiceTargetConvIdRef = useRef<string | null>(null);

  useEffect(() => {
    void fetchApiHealth()
      .then((health) => {
        setApiConfigured(health.configured);
        setLogoUrl(health.logoUrl ?? null);
      })
      .catch(() => setApiConfigured(false));
  }, []);

  useEffect(() => {
    try {
      const compact = conversations.map((conv) => ({
        ...conv,
        messages: conv.messages.map((msg) => ({
          ...msg,
          attachments: msg.attachments?.map((a) => ({
            id: a.id,
            name: a.name,
            size: a.size,
            type: a.type,
          })),
        })),
      }));
      localStorage.setItem(STORAGE_CONVS_KEY, JSON.stringify(compact));
    } catch {
      // Ignore storage quota errors
    }
  }, [conversations]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage errors
    }
    textPlayerRef.current?.setVolume(settings.volume);
    liveClientRef.current?.updateSettings({
      voiceOutputEnabled: settings.voiceOutputEnabled,
      autoPlayVoice: settings.autoPlayVoice,
      volume: settings.volume,
      voiceName: settings.voiceName,
      language: settings.language,
      deviceId: settings.preferredMicId,
    });
  }, [settings]);

  const activeConversation = useMemo(
    () => conversations.find((conv) => conv.id === activeConversationId) ?? null,
    [conversations, activeConversationId],
  );

  const isTypingInActiveChat =
    activeConversationId !== null && typingConversationId === activeConversationId;

  useEffect(() => {
    if (!shouldAutoScrollRef.current) return;
    shouldAutoScrollRef.current = false;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeConversation?.messages.length, isTypingInActiveChat]);

  useEffect(() => {
    textPlayerRef.current = new PcmAudioPlayer({
      onPlaybackChange: (state) => {
        setTextPlaybackState(state);
        if (!state.isPlaying && !state.isPaused) {
          setSpeakingMessageId(null);
        }
      },
      onError: (msg) => setVoiceError(msg),
    });

    return () => {
      abortControllerRef.current?.abort();
      speakAbortRef.current?.abort();
      void liveClientRef.current?.stop();
      void textPlayerRef.current?.dispose();
    };
  }, []);

  useEffect(() => {
    if (!isSidebarOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsSidebarOpen(false);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isSidebarOpen]);

  const stopTextSpeech = useCallback(() => {
    speakAbortRef.current?.abort();
    speakAbortRef.current = null;
    textPlayerRef.current?.interrupt();
    setSpeakingMessageId(null);
  }, []);

  const speakMessage = useCallback(
    async (message: Message) => {
      if (!settings.voiceOutputEnabled || !textPlayerRef.current) return;
      stopTextSpeech();

      const controller = new AbortController();
      speakAbortRef.current = controller;
      setSpeakingMessageId(message.id);

      try {
        await speakAssistantTextWithGemini({
          text: message.content,
          voiceName: settings.voiceName,
          language: settings.language,
          player: textPlayerRef.current,
          signal: controller.signal,
        });
      } catch (error) {
        if ((error as Error)?.name !== 'AbortError') {
          setSpeakingMessageId(null);
          setVoiceError(
            error instanceof Error ? error.message : 'Unable to play Gemini voice response.',
          );
        }
      }
    },
    [settings.language, settings.voiceName, settings.voiceOutputEnabled, stopTextSpeech],
  );

  const commitVoiceTurn = useCallback(
    ({ userText, assistantText }: { userText: string; assistantText: string }) => {
      if (!userText && !assistantText) return;
      const nowTime = formatCurrentTime();
      const newMessages: Message[] = [];

      if (userText) {
        newMessages.push({
          id: `voice-user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'user',
          content: userText,
          timestamp: nowTime,
          viaVoice: true,
        });
      }
      if (assistantText) {
        newMessages.push({
          id: `voice-ai-${Date.now() + 1}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant',
          content: assistantText,
          timestamp: nowTime,
          viaVoice: true,
        });
      }

      const targetId = voiceTargetConvIdRef.current;
      shouldAutoScrollRef.current = true;

      if (!targetId) {
        const newId = `conv-voice-${Date.now()}`;
        voiceTargetConvIdRef.current = newId;
        const created: Conversation = {
          id: newId,
          title: buildTitleFromPrompt(userText || assistantText),
          updatedAt: 'Just now',
          messages: newMessages,
        };
        setConversations((prev) => [created, ...prev]);
        setActiveConversationId(newId);
      } else {
        setConversations((prev) =>
          prev.map((conv) =>
            conv.id === targetId
              ? {
                  ...conv,
                  updatedAt: 'Just now',
                  messages: [...conv.messages, ...newMessages],
                }
              : conv,
          ),
        );
      }
    },
    [],
  );

  const openVoiceMode = async () => {
    stopTextSpeech();
    setVoiceError(null);
    setVoiceTranscripts([]);
    setIsMicMuted(false);
    setOrbState('processing');
    setLiveConnState('connecting');
    setLiveConnDetail(undefined);
    setIsVoiceModeOpen(true);

    voiceTargetConvIdRef.current = activeConversationId;

    const recentContext = activeConversation?.messages
      .slice(-6)
      .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
      .join('\n');

    await liveClientRef.current?.stop();

    const client = new GeminiLiveVoiceClient({
      onConnectionChange: (state, detail) => {
        setLiveConnState(state);
        setLiveConnDetail(detail);
      },
      onOrbStateChange: (state) => setOrbState(state),
      onAudioLevel: (level) => setAudioLevel(level),
      onTranscriptsChange: (entries) => setVoiceTranscripts(entries),
      onPlaybackChange: (state) => setLivePlaybackState(state),
      onTurnCommitted: commitVoiceTurn,
      onError: (msg) => setVoiceError(msg),
    });

    liveClientRef.current = client;

    try {
      await client.start({
        voiceName: settings.voiceName,
        language: settings.language,
        deviceId: settings.preferredMicId,
        recentContext,
        voiceOutputEnabled: settings.voiceOutputEnabled,
        autoPlayVoice: settings.autoPlayVoice,
        volume: settings.volume,
      });
    } catch (error) {
      setVoiceError(
        error instanceof Error ? error.message : 'Unable to start voice conversation.',
      );
      setLiveConnState('error');
      setOrbState('idle');
    }
  };

  const closeVoiceMode = async () => {
    await liveClientRef.current?.stop();
    liveClientRef.current = null;
    setIsVoiceModeOpen(false);
    setLiveConnState('disconnected');
    setOrbState('idle');
    setAudioLevel(0);
    setLivePlaybackState({ isPlaying: false, isPaused: false });
  };

  const handleToggleMute = () => {
    const nextMuted = !isMicMuted;
    setIsMicMuted(nextMuted);
    liveClientRef.current?.setMuted(nextMuted);
  };

  const handleToggleVoiceModePlayPause = async () => {
    if (livePlaybackState.isPaused) {
      await liveClientRef.current?.resumePlayback();
    } else {
      await liveClientRef.current?.pausePlayback();
    }
  };

  const handleToggleHeaderPlayPause = async () => {
    if (textPlaybackState.isPaused) {
      await textPlayerRef.current?.resume();
    } else {
      await textPlayerRef.current?.pause();
    }
  };

  const handleNewChat = () => {
    abortControllerRef.current?.abort();
    stopTextSpeech();
    setTypingConversationId(null);
    setActiveConversationId(null);
    scrollAreaRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleSelectConversation = (id: string) => {
    setActiveConversationId(id);
    scrollAreaRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleDeleteConversation = (id: string) => {
    if (typingConversationId === id) {
      abortControllerRef.current?.abort();
      setTypingConversationId(null);
    }

    setConversations((prev) => {
      const remaining = prev.filter((item) => item.id !== id);
      if (activeConversationId === id) {
        setActiveConversationId(remaining[0]?.id ?? null);
      }
      return remaining;
    });
  };

  const handleClearHistory = () => {
    abortControllerRef.current?.abort();
    stopTextSpeech();
    setTypingConversationId(null);
    setConversations([]);
    setActiveConversationId(null);
  };

  const handleSendMessage = async (prompt: string, attachments: Attachment[] = []) => {
    const trimmed = prompt.trim();
    if (!trimmed && attachments.length === 0) return;

    abortControllerRef.current?.abort();
    stopTextSpeech();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const userMessage: Message = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: formatCurrentTime(),
      attachments: attachments.length > 0 ? attachments : undefined,
    };

    let targetConversationId = activeConversationId;
    let historySnapshot: Message[] = [];

    if (!targetConversationId) {
      const newId = `conv-${Date.now()}`;
      const newConv: Conversation = {
        id: newId,
        title: buildTitleFromPrompt(trimmed),
        updatedAt: 'Just now',
        messages: [userMessage],
      };
      targetConversationId = newId;
      historySnapshot = [userMessage];
      setConversations((prev) => [newConv, ...prev]);
      setActiveConversationId(newId);
    } else {
      const existing = conversations.find((c) => c.id === targetConversationId);
      historySnapshot = existing ? [...existing.messages] : [];
      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === targetConversationId
            ? {
                ...conv,
                updatedAt: 'Just now',
                messages: [...conv.messages, userMessage],
              }
            : conv,
        ),
      );
    }

    setTypingConversationId(targetConversationId);
    shouldAutoScrollRef.current = true;

    try {
      const replyContent = await sendGeminiChat({
        history: historySnapshot,
        prompt: trimmed,
        attachments,
        language: settings.language,
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      const assistantMessage: Message = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        content: replyContent,
        timestamp: formatCurrentTime(),
      };

      shouldAutoScrollRef.current = true;
      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === targetConversationId
            ? {
                ...conv,
                updatedAt: 'Just now',
                messages: [...conv.messages, assistantMessage],
              }
            : conv,
        ),
      );

      if (settings.voiceOutputEnabled && settings.autoPlayVoice) {
        void speakMessage(assistantMessage);
      }
    } catch (error) {
      if ((error as Error)?.name !== 'AbortError') {
        const errText =
          error instanceof Error
            ? error.message
            : 'Sorry, something went wrong while contacting Gemini.';
        const errorMessage: Message = {
          id: `assistant-err-${Date.now()}`,
          role: 'assistant',
          content: `Could not complete the request: ${errText}`,
          timestamp: formatCurrentTime(),
        };
        shouldAutoScrollRef.current = true;
        setConversations((prev) =>
          prev.map((conv) =>
            conv.id === targetConversationId
              ? { ...conv, messages: [...conv.messages, errorMessage] }
              : conv,
          ),
        );
      }
    } finally {
      if (!controller.signal.aborted) {
        setTypingConversationId((current) => (current === targetConversationId ? null : current));
      }
    }
  };

  const showCompactWelcome =
    activeConversation !== null && activeConversation.id === INITIAL_CONVERSATIONS[0]?.id;

  return (
    <div className="app-shell">
      <Sidebar
        conversations={conversations}
        activeConversationId={activeConversationId}
        isOpenMobile={isSidebarOpen}
        settings={settings}
        onSelectConversation={handleSelectConversation}
        onNewChat={handleNewChat}
        onDeleteConversation={handleDeleteConversation}
        onCloseMobile={() => setIsSidebarOpen(false)}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />

      <div className="chat-workspace">
        <ChatHeader
          title={activeConversation?.title ?? 'New conversation'}
          logoUrl={logoUrl}
          apiConfigured={apiConfigured}
          playbackState={textPlaybackState}
          onOpenSidebar={() => setIsSidebarOpen(true)}
          onNewChat={handleNewChat}
          onOpenVoiceMode={() => void openVoiceMode()}
          onTogglePlayPause={() => void handleToggleHeaderPlayPause()}
          onStopSpeaking={stopTextSpeech}
        />

        <main className="chat-main" aria-label="Chat conversation">
          <div className="chat-scroll-area" ref={scrollAreaRef}>
            <div className="chat-container">
              {!activeConversation ? (
                <WelcomeHero
                  suggestions={SUGGESTION_CARDS}
                  onSelectSuggestion={(prompt) => void handleSendMessage(prompt)}
                />
              ) : (
                <>
                  {showCompactWelcome && (
                    <>
                      <WelcomeHero
                        compact
                        suggestions={SUGGESTION_CARDS}
                        onSelectSuggestion={(prompt) => void handleSendMessage(prompt)}
                      />
                      <div className="thread-divider" aria-hidden="true">
                        <span>Sample conversation</span>
                      </div>
                    </>
                  )}

                  <div className="messages-list" role="log" aria-live="polite" aria-relevant="additions">
                    {activeConversation.messages.map((msg) => (
                      <MessageBubble
                        key={msg.id}
                        message={msg}
                        voiceOutputEnabled={settings.voiceOutputEnabled}
                        isSpeakingThis={speakingMessageId === msg.id}
                        onSpeakMessage={(m) => void speakMessage(m)}
                        onStopSpeaking={stopTextSpeech}
                      />
                    ))}
                    {isTypingInActiveChat && <TypingIndicator />}
                  </div>
                </>
              )}
              <div ref={messagesEndRef} />
            </div>
          </div>

          <div className="composer-dock">
            <div className="chat-container">
              <ChatInput
                onSend={(t, a) => void handleSendMessage(t, a)}
                onOpenVoiceMode={() => void openVoiceMode()}
                disabled={typingConversationId !== null}
                enterToSend={settings.enterToSend}
                language={settings.language}
                preferredMicId={settings.preferredMicId}
              />
            </div>
          </div>
        </main>
      </div>

      <VoiceModeOverlay
        isOpen={isVoiceModeOpen}
        connectionState={liveConnState}
        connectionDetail={liveConnDetail}
        orbState={orbState}
        audioLevel={audioLevel}
        isMicMuted={isMicMuted}
        playbackState={livePlaybackState}
        voiceOutputEnabled={settings.voiceOutputEnabled}
        volume={settings.volume}
        voiceName={settings.voiceName}
        language={settings.language}
        transcripts={voiceTranscripts}
        errorMessage={voiceError}
        onToggleMute={handleToggleMute}
        onTogglePlayPause={() => void handleToggleVoiceModePlayPause()}
        onStopSpeaking={() => liveClientRef.current?.stopSpeaking()}
        onChangeVolume={(next) => setSettings((prev) => ({ ...prev, volume: next }))}
        onEndConversation={() => void closeVoiceMode()}
        onReturnToTextChat={() => void closeVoiceMode()}
      />

      <SettingsModal
        isOpen={isSettingsOpen}
        settings={settings}
        onSave={setSettings}
        onClearHistory={handleClearHistory}
        onClose={() => setIsSettingsOpen(false)}
      />
    </div>
  );
}

export default App;

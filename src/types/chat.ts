export type MessageRole = 'user' | 'assistant';

export type GeminiVoiceName =
  | 'Aoede'
  | 'Puck'
  | 'Charon'
  | 'Kore'
  | 'Fenrir'
  | 'Zephyr'
  | 'Leda'
  | 'Orus';

export type VoiceOrbState = 'idle' | 'listening' | 'processing' | 'speaking';

export interface Attachment {
  id: string;
  name: string;
  size: number;
  type: string;
  textContent?: string;
  base64Data?: string;
}

export interface Message {
  id: string;
  role: MessageRole;
  content: string;
  timestamp: string;
  attachments?: Attachment[];
  viaVoice?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  updatedAt: string;
  messages: Message[];
}

export interface SuggestionItem {
  id: string;
  title: string;
  description: string;
  prompt: string;
  icon: 'lightbulb' | 'pen' | 'sparkles' | 'compass';
}

export interface UserSettings {
  displayName: string;
  roleLabel: string;
  enterToSend: boolean;
  voiceOutputEnabled: boolean;
  autoPlayVoice: boolean;
  voiceName: GeminiVoiceName;
  language: string;
  volume: number;
  preferredMicId: string;
}

export interface VoiceTranscriptEntry {
  id: string;
  role: MessageRole;
  text: string;
  timestamp: string;
  isFinal: boolean;
}

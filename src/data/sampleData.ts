import type { Conversation, GeminiVoiceName, SuggestionItem, UserSettings } from '../types/chat';

export const GEMINI_VOICES: { name: GeminiVoiceName; tone: string }[] = [
  { name: 'Aoede', tone: 'Warm & expressive' },
  { name: 'Puck', tone: 'Upbeat & friendly' },
  { name: 'Kore', tone: 'Calm & clear' },
  { name: 'Zephyr', tone: 'Bright & breezy' },
  { name: 'Charon', tone: 'Deep & steady' },
  { name: 'Fenrir', tone: 'Crisp & energetic' },
  { name: 'Leda', tone: 'Soft & soothing' },
  { name: 'Orus', tone: 'Balanced & articulate' },
];

export const SUPPORTED_LANGUAGES: { code: string; label: string }[] = [
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'es-ES', label: 'Spanish' },
  { code: 'fr-FR', label: 'French' },
  { code: 'de-DE', label: 'German' },
  { code: 'hi-IN', label: 'Hindi' },
  { code: 'ja-JP', label: 'Japanese' },
  { code: 'pt-BR', label: 'Portuguese (Brazil)' },
  { code: 'zh-CN', label: 'Chinese (Mandarin)' },
];

export const SUGGESTION_CARDS: SuggestionItem[] = [
  {
    id: 'explain',
    title: 'Explain a topic',
    description: 'Break down complex ideas into clear, simple steps.',
    prompt: 'Explain how quantum computing differs from classical computing in plain English.',
    icon: 'lightbulb',
  },
  {
    id: 'write',
    title: 'Help me write',
    description: 'Draft emails, blog posts, summaries, or polite replies.',
    prompt: 'Help me write a friendly follow-up email after a product design interview.',
    icon: 'pen',
  },
  {
    id: 'brainstorm',
    title: 'Brainstorm ideas',
    description: 'Spark creative concepts for projects, names, or campaigns.',
    prompt: 'Brainstorm 5 creative weekend side-project ideas using modern web APIs.',
    icon: 'sparkles',
  },
  {
    id: 'plan',
    title: 'Plan a workflow',
    description: 'Organize tasks, checklists, and milestones effortlessly.',
    prompt: 'Create a 4-week study plan to learn TypeScript and React from scratch.',
    icon: 'compass',
  },
];

export const INITIAL_CONVERSATIONS: Conversation[] = [
  {
    id: 'conv-welcome-sample',
    title: 'Designing a calm morning routine',
    updatedAt: 'Just now',
    messages: [
      {
        id: 'msg-1',
        role: 'user',
        content: 'Can you suggest a simple 20-minute morning routine to start the day focused without feeling rushed?',
        timestamp: '9:40 AM',
      },
      {
        id: 'msg-2',
        role: 'assistant',
        content:
          "Here is a calm, practical 20-minute morning routine you can stick to:\n\n• **Minutes 0–5: Hydrate & Light** — Drink a glass of water and step near a window for natural daylight.\n• **Minutes 5–10: Gentle Movement** — Do light neck, shoulder, and back stretches to shake off sleepiness.\n• **Minutes 10–15: Quiet Reset** — Take five slow breaths or jot down one thing you feel grateful for.\n• **Minutes 15–20: Top 3 Priorities** — Write down the three most important tasks for today before opening notifications.\n\nWould you like me to customize this for busy weekdays or add a quick breakfast idea?",
        timestamp: '9:40 AM',
      },
    ],
  },
  {
    id: 'conv-react-perf',
    title: 'React state tips & tricks',
    updatedAt: 'Yesterday',
    messages: [
      {
        id: 'msg-3',
        role: 'user',
        content: 'When should I lift state up vs. keep state local in React?',
        timestamp: 'Yesterday',
      },
      {
        id: 'msg-4',
        role: 'assistant',
        content:
          "Keep state **local** by default so components stay self-contained and easy to reason about. Lift state up only when two or more sibling components need to stay in sync or share the same source of truth.\n\nA helpful rule of thumb:\n• **Local**: input drafts, open/closed dropdowns, hover states.\n• **Lifted / Shared**: active conversation selection, user preferences, or filter controls affecting multiple panels.",
        timestamp: 'Yesterday',
      },
    ],
  },
];

export const DEFAULT_SETTINGS: UserSettings = {
  displayName: 'Alex Morgan',
  roleLabel: 'Gemini Assistant',
  enterToSend: true,
  voiceOutputEnabled: true,
  autoPlayVoice: true,
  voiceName: 'Aoede',
  language: 'en-US',
  volume: 0.9,
  preferredMicId: 'default',
};

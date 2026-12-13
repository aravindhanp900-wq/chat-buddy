import type { Attachment, GeminiVoiceName, Message } from '../types/chat';

export interface HealthStatus {
  ok: boolean;
  configured: boolean;
  liveModel: string;
  textModel: string;
  voices: GeminiVoiceName[];
  logoUrl?: string | null;
}

export interface LiveTokenResponse {
  token: string;
  model: string;
  apiVersion: 'v1alpha' | 'v1beta';
  voiceName: GeminiVoiceName;
  language: string;
  expireTime: string;
}

export interface ChatCompletionRequest {
  history: Message[];
  prompt: string;
  attachments?: Attachment[];
  language?: string;
  signal?: AbortSignal;
}

const TEXT_MIME_PREFIXES = ['text/', 'application/json', 'application/xml', 'application/javascript'];
const TEXT_EXTENSIONS = /\.(txt|md|markdown|csv|tsv|json|yaml|yml|ts|tsx|js|jsx|py|html|css|sql|log)$/i;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export async function readFileAsAttachment(file: File): Promise<Attachment> {
  if (file.size > MAX_ATTACHMENT_BYTES) {
    throw new Error(`"${file.name}" exceeds the 10 MB upload limit.`);
  }

  const base: Attachment = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${file.name}`,
    name: file.name,
    size: file.size,
    type: file.type || 'application/octet-stream',
  };

  const isText =
    TEXT_MIME_PREFIXES.some((prefix) => file.type.startsWith(prefix)) ||
    TEXT_EXTENSIONS.test(file.name);

  if (isText) {
    const textContent = await file.text();
    return { ...base, textContent };
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }

  return {
    ...base,
    base64Data: btoa(binary),
  };
}

async function parseJsonResponse<T>(response: Response): Promise<T> {
  const payload = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) {
    throw new Error(payload.error || `Server request failed (${response.status}).`);
  }
  return payload;
}

export async function fetchApiHealth(): Promise<HealthStatus> {
  const response = await fetch('/api/health');
  return parseJsonResponse<HealthStatus>(response);
}

export async function fetchLiveToken(params: {
  voiceName: GeminiVoiceName;
  language: string;
  recentContext?: string;
  resumptionHandle?: string;
}): Promise<LiveTokenResponse> {
  const response = await fetch('/api/live-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonResponse<LiveTokenResponse>(response);
}

export async function sendGeminiChat({
  history,
  prompt,
  attachments,
  language = 'en-US',
  signal,
}: ChatCompletionRequest): Promise<string> {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      history: history.map((m) => ({ role: m.role, content: m.content })),
      prompt,
      attachments: attachments?.map((a) => ({
        name: a.name,
        size: a.size,
        type: a.type,
        textContent: a.textContent,
        base64Data: a.base64Data,
      })),
      language,
    }),
  });

  const data = await parseJsonResponse<{ reply: string }>(response);
  return data.reply;
}

export async function transcribeAudioWithGemini(params: {
  audioBlob: Blob;
  language: string;
}): Promise<string> {
  const buffer = await params.audioBlob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }

  const response = await fetch('/api/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audioBase64: btoa(binary),
      mimeType: params.audioBlob.type || 'audio/webm',
      language: params.language,
    }),
  });

  const data = await parseJsonResponse<{ transcript: string }>(response);
  return data.transcript;
}

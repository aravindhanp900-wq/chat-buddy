import { GoogleGenAI, Modality, type LiveServerMessage, type Session } from '@google/genai';
import { describeMicrophoneError, MicrophoneStreamer } from '../audio/micStreamer';
import { PcmAudioPlayer } from '../audio/pcmPlayer';
import { parseSampleRateFromMime } from '../audio/pcmUtils';
import type { GeminiVoiceName, VoiceOrbState, VoiceTranscriptEntry } from '../types/chat';
import { formatCurrentTime } from '../utils/formatText';
import { fetchLiveToken } from './chatService';

export type LiveConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';

export interface GeminiLiveCallbacks {
  onConnectionChange?: (state: LiveConnectionState, detail?: string) => void;
  onOrbStateChange?: (state: VoiceOrbState) => void;
  onAudioLevel?: (level: number) => void;
  onTranscriptsChange?: (entries: VoiceTranscriptEntry[]) => void;
  onPlaybackChange?: (state: { isPlaying: boolean; isPaused: boolean }) => void;
  onTurnCommitted?: (turn: { userText: string; assistantText: string }) => void;
  onError?: (message: string) => void;
}

export interface GeminiLiveStartOptions {
  voiceName: GeminiVoiceName;
  language: string;
  deviceId?: string;
  recentContext?: string;
  voiceOutputEnabled: boolean;
  autoPlayVoice: boolean;
  volume: number;
}

function mergeTranscriptChunk(existing: string, incoming: string): string {
  const next = incoming;
  if (!next) return existing;
  if (!existing) return next;
  // Handle cumulative vs incremental transcription updates cleanly
  if (next.startsWith(existing)) return next;
  if (existing.endsWith(next)) return existing;
  return `${existing}${next}`;
}

export class GeminiLiveVoiceClient {
  private session: Session | null = null;
  private micStreamer: MicrophoneStreamer | null = null;
  private pcmPlayer: PcmAudioPlayer;
  private callbacks: GeminiLiveCallbacks;
  private options: GeminiLiveStartOptions | null = null;

  private connectionState: LiveConnectionState = 'disconnected';
  private playbackState = { isPlaying: false, isPaused: false };

  private resumptionHandle: string | undefined;
  private reconnectAttempts = 0;
  private reconnectTimer: number | null = null;
  private intentionallyClosed = false;

  private transcripts: VoiceTranscriptEntry[] = [];
  private currentTurnIndex = 0;
  private committedTurnKeys = new Set<string>();
  private currentUserBuffer = '';
  private currentAssistantBuffer = '';
  private currentUserEntryId: string | null = null;
  private currentAssistantEntryId: string | null = null;

  constructor(callbacks: GeminiLiveCallbacks = {}) {
    this.callbacks = callbacks;
    this.pcmPlayer = new PcmAudioPlayer({
      onPlaybackChange: (state) => {
        this.playbackState = state;
        this.callbacks.onPlaybackChange?.(state);
        if (state.isPlaying) {
          this.setOrbState('speaking');
        } else if (this.connectionState === 'connected' && !state.isPaused) {
          this.setOrbState(this.micStreamer?.isMuted() ? 'idle' : 'listening');
        }
      },
      onLevel: (level) => {
        if (this.playbackState.isPlaying) {
          this.callbacks.onAudioLevel?.(level);
        }
      },
      onError: (msg) => this.callbacks.onError?.(msg),
    });
  }

  async start(options: GeminiLiveStartOptions): Promise<void> {
    this.options = options;
    this.intentionallyClosed = false;
    this.reconnectAttempts = 0;
    this.resumptionHandle = undefined;
    this.transcripts = [];
    this.committedTurnKeys.clear();
    this.resetTurnBuffers();
    this.pcmPlayer.setVolume(options.volume);
    await this.pcmPlayer.ensureUnlocked();

    await this.startMicrophone(options.deviceId);
    await this.openLiveSession(false);
  }

  private async startMicrophone(deviceId?: string): Promise<void> {
    if (this.micStreamer) {
      await this.micStreamer.stop();
    }

    const streamer = new MicrophoneStreamer({
      deviceId,
      onAudioChunk: (base64Pcm16) => {
        if (this.session && this.connectionState === 'connected') {
          try {
            this.session.sendRealtimeInput({
              audio: {
                data: base64Pcm16,
                mimeType: 'audio/pcm;rate=16000',
              },
            });
          } catch {
            // Reconnect handler manages dropped sockets
          }
        }
      },
      onLevel: (level) => {
        if (!this.playbackState.isPlaying) {
          this.callbacks.onAudioLevel?.(level);
        }
      },
      onError: (msg) => this.callbacks.onError?.(msg),
    });

    try {
      await streamer.start();
      this.micStreamer = streamer;
    } catch (error) {
      const friendly = describeMicrophoneError(error);
      this.setConnectionState('error', friendly);
      this.callbacks.onError?.(friendly);
      throw new Error(friendly);
    }
  }

  private async openLiveSession(isReconnect: boolean): Promise<void> {
    if (!this.options) return;
    this.setConnectionState(isReconnect ? 'reconnecting' : 'connecting');
    this.setOrbState('processing');

    try {
      const tokenInfo = await fetchLiveToken({
        voiceName: this.options.voiceName,
        language: this.options.language,
        recentContext: this.options.recentContext,
        resumptionHandle: this.resumptionHandle,
      });

      const ai = new GoogleGenAI({
        apiKey: tokenInfo.token,
        httpOptions: { apiVersion: tokenInfo.apiVersion },
      });

      const session = await ai.live.connect({
        model: tokenInfo.model,
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          sessionResumption: this.resumptionHandle ? { handle: this.resumptionHandle } : {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: tokenInfo.voiceName,
              },
            },
          },
        },
        callbacks: {
          onopen: () => {
            this.reconnectAttempts = 0;
            this.setConnectionState('connected');
            this.setOrbState(this.micStreamer?.isMuted() ? 'idle' : 'listening');
          },
          onmessage: (message) => {
            this.handleServerMessage(message);
          },
          onerror: (event) => {
            const msg = event?.message || 'Gemini Live connection encountered an error.';
            this.callbacks.onError?.(msg);
          },
          onclose: (event) => {
            this.session = null;
            if (this.intentionallyClosed) {
              this.setConnectionState('disconnected');
              this.setOrbState('idle');
              return;
            }
            const reason = event?.reason || `Connection closed (${event?.code ?? 1000}).`;
            this.scheduleReconnect(reason);
          },
        },
      });

      if (this.intentionallyClosed) {
        session.close();
        return;
      }

      this.session = session;
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not start Gemini Live session.';
      if (isReconnect) {
        this.scheduleReconnect(msg);
      } else {
        this.setConnectionState('error', msg);
        this.setOrbState('idle');
        this.callbacks.onError?.(msg);
      }
    }
  }

  private scheduleReconnect(reason: string): void {
    if (this.intentionallyClosed) return;
    if (this.reconnectAttempts >= 3) {
      this.setConnectionState('error', `Disconnected: ${reason}`);
      this.setOrbState('idle');
      this.callbacks.onError?.(`Voice session disconnected (${reason}). Tap Voice Mode to reconnect.`);
      return;
    }

    this.reconnectAttempts += 1;
    const delayMs = 800 * 2 ** (this.reconnectAttempts - 1);
    this.setConnectionState('reconnecting', `Reconnecting (${this.reconnectAttempts}/3)…`);
    this.setOrbState('processing');

    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
    }
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.intentionallyClosed) {
        void this.openLiveSession(true);
      }
    }, delayMs);
  }

  private handleServerMessage(message: LiveServerMessage): void {
    if (message.sessionResumptionUpdate?.newHandle && message.sessionResumptionUpdate.resumable) {
      this.resumptionHandle = message.sessionResumptionUpdate.newHandle;
    }

    if (message.goAway) {
      // Server requested graceful rotation; reconnect cleanly using resumption handle
      this.session?.close();
      return;
    }

    const sc = message.serverContent;
    if (!sc) return;

    if (sc.interrupted) {
      this.pcmPlayer.interrupt();
      this.finalizeAssistantTranscript();
      this.setOrbState(this.micStreamer?.isMuted() ? 'idle' : 'listening');
    }

    const interimText = sc.interimInputTranscription?.text;
    if (interimText) {
      this.upsertTranscript('user', interimText, false);
    }

    const inputText = sc.inputTranscription?.text;
    if (inputText) {
      this.currentUserBuffer = mergeTranscriptChunk(this.currentUserBuffer, inputText);
      this.upsertTranscript('user', this.currentUserBuffer, Boolean(sc.inputTranscription?.finished));
      if (!this.playbackState.isPlaying) {
        this.setOrbState('processing');
      }
    }

    const outputTranscript = sc.outputTranscription?.text;
    if (outputTranscript) {
      this.currentAssistantBuffer = mergeTranscriptChunk(this.currentAssistantBuffer, outputTranscript);
      this.upsertTranscript(
        'assistant',
        this.currentAssistantBuffer,
        Boolean(sc.outputTranscription?.finished),
      );
    }

    const parts = sc.modelTurn?.parts || [];
    for (const part of parts) {
      if (part.text && !outputTranscript) {
        this.currentAssistantBuffer = mergeTranscriptChunk(this.currentAssistantBuffer, part.text);
        this.upsertTranscript('assistant', this.currentAssistantBuffer, false);
      }
      if (
        part.inlineData?.data &&
        this.options?.voiceOutputEnabled &&
        this.options?.autoPlayVoice
      ) {
        const rate = parseSampleRateFromMime(part.inlineData.mimeType, 24000);
        this.pcmPlayer.enqueuePcmBase64(part.inlineData.data, rate);
      }
    }

    if (sc.turnComplete) {
      this.commitCurrentTurn();
      if (!this.playbackState.isPlaying) {
        this.setOrbState(this.micStreamer?.isMuted() ? 'idle' : 'listening');
      }
    }
  }

  private upsertTranscript(role: 'user' | 'assistant', rawText: string, isFinal: boolean): void {
    const text = rawText.trim();
    if (!text) return;

    const existingId = role === 'user' ? this.currentUserEntryId : this.currentAssistantEntryId;
    const entryId = existingId || `vt-${this.currentTurnIndex}-${role}`;

    if (role === 'user') {
      this.currentUserEntryId = entryId;
    } else {
      this.currentAssistantEntryId = entryId;
    }

    const idx = this.transcripts.findIndex((t) => t.id === entryId);
    const updated: VoiceTranscriptEntry = {
      id: entryId,
      role,
      text,
      timestamp: idx >= 0 ? this.transcripts[idx].timestamp : formatCurrentTime(),
      isFinal,
    };

    if (idx >= 0) {
      this.transcripts = [
        ...this.transcripts.slice(0, idx),
        updated,
        ...this.transcripts.slice(idx + 1),
      ];
    } else {
      this.transcripts = [...this.transcripts, updated];
    }

    this.callbacks.onTranscriptsChange?.(this.transcripts);
  }

  private finalizeAssistantTranscript(): void {
    if (!this.currentAssistantEntryId) return;
    this.transcripts = this.transcripts.map((entry) =>
      entry.id === this.currentAssistantEntryId ? { ...entry, isFinal: true } : entry,
    );
    this.callbacks.onTranscriptsChange?.(this.transcripts);
  }

  private commitCurrentTurn(): void {
    const turnKey = `turn-${this.currentTurnIndex}`;
    const userText = this.currentUserBuffer.trim();
    const assistantText = this.currentAssistantBuffer.trim();

    this.transcripts = this.transcripts.map((entry) =>
      entry.id === this.currentUserEntryId || entry.id === this.currentAssistantEntryId
        ? { ...entry, isFinal: true }
        : entry,
    );
    this.callbacks.onTranscriptsChange?.(this.transcripts);

    if ((userText || assistantText) && !this.committedTurnKeys.has(turnKey)) {
      this.committedTurnKeys.add(turnKey);
      this.callbacks.onTurnCommitted?.({ userText, assistantText });
    }

    this.currentTurnIndex += 1;
    this.resetTurnBuffers();
  }

  private resetTurnBuffers(): void {
    this.currentUserBuffer = '';
    this.currentAssistantBuffer = '';
    this.currentUserEntryId = null;
    this.currentAssistantEntryId = null;
  }

  updateSettings(partial: Partial<GeminiLiveStartOptions>): void {
    if (!this.options) return;
    this.options = { ...this.options, ...partial };
    if (typeof partial.volume === 'number') {
      this.pcmPlayer.setVolume(partial.volume);
    }
    if (partial.voiceOutputEnabled === false || partial.autoPlayVoice === false) {
      this.pcmPlayer.interrupt();
    }
  }

  setMuted(muted: boolean): void {
    this.micStreamer?.setMuted(muted);
    if (this.session && muted) {
      try {
        this.session.sendRealtimeInput({ audioStreamEnd: true });
      } catch {
        // Ignore if closing
      }
    }
    if (!this.playbackState.isPlaying && this.connectionState === 'connected') {
      this.setOrbState(muted ? 'idle' : 'listening');
    }
  }

  async pausePlayback(): Promise<void> {
    await this.pcmPlayer.pause();
  }

  async resumePlayback(): Promise<void> {
    await this.pcmPlayer.resume();
  }

  stopSpeaking(): void {
    this.pcmPlayer.interrupt();
    if (this.connectionState === 'connected') {
      this.setOrbState(this.micStreamer?.isMuted() ? 'idle' : 'listening');
    }
  }

  async stop(): Promise<void> {
    this.intentionallyClosed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.commitCurrentTurn();

    try {
      this.session?.close();
    } catch {
      // Ignore close errors
    }
    this.session = null;

    await this.micStreamer?.stop();
    this.micStreamer = null;

    await this.pcmPlayer.dispose();
    this.setConnectionState('disconnected');
    this.setOrbState('idle');
  }

  private setConnectionState(state: LiveConnectionState, detail?: string): void {
    this.connectionState = state;
    this.callbacks.onConnectionChange?.(state, detail);
  }

  private setOrbState(state: VoiceOrbState): void {
    this.callbacks.onOrbStateChange?.(state);
  }
}

/**
 * Generates native Gemini spoken audio for a single assistant text reply
 * via a short-lived ephemeral-token Live session when Voice Output is enabled.
 */
export async function speakAssistantTextWithGemini(params: {
  text: string;
  voiceName: GeminiVoiceName;
  language: string;
  player: PcmAudioPlayer;
  signal?: AbortSignal;
}): Promise<void> {
  const tokenInfo = await fetchLiveToken({
    voiceName: params.voiceName,
    language: params.language,
  });

  if (params.signal?.aborted) return;

  const ai = new GoogleGenAI({
    apiKey: tokenInfo.token,
    httpOptions: { apiVersion: tokenInfo.apiVersion },
  });

  await params.player.ensureUnlocked();

  await new Promise<void>((resolve, reject) => {
    let finished = false;
    let activeSession: Session | null = null;

    const cleanup = () => {
      if (finished) return;
      finished = true;
      try {
        activeSession?.close();
      } catch {
        // Ignore
      }
      resolve();
    };

    const onAbort = () => {
      params.player.interrupt();
      cleanup();
    };
    params.signal?.addEventListener('abort', onAbort, { once: true });

    void ai.live
      .connect({
        model: tokenInfo.model,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: tokenInfo.voiceName,
              },
            },
          },
        },
        callbacks: {
          onopen: () => {
            if (params.signal?.aborted) {
              cleanup();
            }
          },
          onmessage: (msg) => {
            if (params.signal?.aborted) return;
            const parts = msg.serverContent?.modelTurn?.parts || [];
            for (const part of parts) {
              if (part.inlineData?.data) {
                const rate = parseSampleRateFromMime(part.inlineData.mimeType, 24000);
                params.player.enqueuePcmBase64(part.inlineData.data, rate);
              }
            }
            if (msg.serverContent?.turnComplete) {
              cleanup();
            }
          },
          onerror: (err) => {
            if (!finished) {
              finished = true;
              reject(new Error(err?.message || 'Gemini speech synthesis failed.'));
            }
          },
          onclose: () => {
            cleanup();
          },
        },
      })
      .then((session) => {
        activeSession = session;
        if (params.signal?.aborted) {
          cleanup();
          return;
        }
        session.sendClientContent({
          turns: [
            {
              role: 'user',
              parts: [
                {
                  text: `Read the following assistant reply aloud naturally and expressively without adding extra commentary:\n\n${params.text}`,
                },
              ],
            },
          ],
          turnComplete: true,
        });
      })
      .catch((err) => {
        if (!finished) {
          finished = true;
          reject(err);
        }
      });
  });
}

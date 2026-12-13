import { base64ToFloat32, computeRmsLevel } from './pcmUtils';

export interface PcmPlayerCallbacks {
  onPlaybackChange?: (state: { isPlaying: boolean; isPaused: boolean }) => void;
  onLevel?: (level: number) => void;
  onError?: (message: string) => void;
}

export class PcmAudioPlayer {
  private audioContext: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  private volume = 0.9;
  private paused = false;
  private callbacks: PcmPlayerCallbacks;

  constructor(callbacks: PcmPlayerCallbacks = {}) {
    this.callbacks = callbacks;
  }

  private ensureContext(): AudioContext {
    if (!this.audioContext || this.audioContext.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioContext = new AudioCtx({ sampleRate: 24000 });
      this.gainNode = this.audioContext.createGain();
      this.gainNode.gain.value = this.volume;
      this.gainNode.connect(this.audioContext.destination);
      this.nextStartTime = this.audioContext.currentTime;
    }
    return this.audioContext;
  }

  async ensureUnlocked(): Promise<void> {
    try {
      const ctx = this.ensureContext();
      if (ctx.state === 'suspended' && !this.paused) {
        await ctx.resume();
      }
    } catch {
      this.callbacks.onError?.('Unable to initialize browser audio playback.');
    }
  }

  enqueuePcmBase64(base64Pcm16: string, sampleRate = 24000): void {
    try {
      const ctx = this.ensureContext();
      if (ctx.state === 'suspended' && !this.paused) {
        void ctx.resume();
      }

      const samples = base64ToFloat32(base64Pcm16);
      if (samples.length === 0) return;

      const buffer = ctx.createBuffer(1, samples.length, sampleRate);
      buffer.copyToChannel(samples, 0);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      if (this.gainNode) {
        source.connect(this.gainNode);
      } else {
        source.connect(ctx.destination);
      }

      const now = ctx.currentTime;
      if (this.nextStartTime < now) {
        this.nextStartTime = now + 0.02;
      }

      const startAt = this.nextStartTime;
      this.nextStartTime = startAt + buffer.duration;

      this.activeSources.add(source);
      this.callbacks.onLevel?.(computeRmsLevel(samples));
      this.emitState();

      source.onended = () => {
        this.activeSources.delete(source);
        if (this.activeSources.size === 0) {
          this.callbacks.onLevel?.(0);
        }
        this.emitState();
      };

      source.start(startAt);
    } catch {
      this.callbacks.onError?.('Audio playback encountered a decoding error.');
    }
  }

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.gainNode && this.audioContext) {
      this.gainNode.gain.setTargetAtTime(this.volume, this.audioContext.currentTime, 0.02);
    }
  }

  async pause(): Promise<void> {
    if (!this.audioContext || this.paused) return;
    this.paused = true;
    await this.audioContext.suspend().catch(() => {});
    this.callbacks.onLevel?.(0);
    this.emitState();
  }

  async resume(): Promise<void> {
    if (!this.audioContext || !this.paused) return;
    this.paused = false;
    await this.audioContext.resume().catch(() => {});
    this.emitState();
  }

  interrupt(): void {
    for (const source of this.activeSources) {
      try {
        source.onended = null;
        source.stop();
        source.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.activeSources.clear();
    if (this.audioContext) {
      this.nextStartTime = this.audioContext.currentTime;
    }
    this.paused = false;
    this.callbacks.onLevel?.(0);
    this.emitState();
  }

  async dispose(): Promise<void> {
    this.interrupt();
    if (this.audioContext && this.audioContext.state !== 'closed') {
      await this.audioContext.close().catch(() => {});
    }
    this.audioContext = null;
    this.gainNode = null;
  }

  private emitState(): void {
    this.callbacks.onPlaybackChange?.({
      isPlaying: this.activeSources.size > 0 && !this.paused,
      isPaused: this.paused && this.activeSources.size > 0,
    });
  }
}

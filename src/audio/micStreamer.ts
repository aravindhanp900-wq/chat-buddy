import { computeRmsLevel, downsampleFloat32ToInt16, int16ToBase64 } from './pcmUtils';

export interface MicStreamerOptions {
  deviceId?: string;
  onAudioChunk: (base64Pcm16: string) => void;
  onLevel?: (level: number) => void;
  onError?: (message: string) => void;
}

const WORKLET_CODE = `
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buffer = [];
    this._chunkSize = 2048;
  }
  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const channel = input[0];
    for (let i = 0; i < channel.length; i++) {
      this._buffer.push(channel[i]);
    }
    if (this._buffer.length >= this._chunkSize) {
      const slice = new Float32Array(this._buffer);
      this._buffer = [];
      this.port.postMessage(slice, [slice.buffer]);
    }
    return true;
  }
}
registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
`;

export function describeMicrophoneError(error: unknown): string {
  const err = error as { name?: string; message?: string };
  switch (err?.name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Microphone access was denied. Allow microphone permission in your browser settings and try again.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No microphone was detected. Connect a microphone and try again.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'Your microphone is currently busy or unavailable in another application.';
    case 'SecurityError':
      return 'Microphone access requires a secure context (HTTPS or localhost).';
    default:
      return err?.message || 'Unable to access microphone.';
  }
}

export class MicrophoneStreamer {
  private stream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private silentGain: GainNode | null = null;
  private workletUrl: string | null = null;
  private muted = false;
  private stopped = false;

  private readonly options: MicStreamerOptions;

  constructor(options: MicStreamerOptions) {
    this.options = options;
  }

  async start(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('This browser does not support microphone audio capture.');
    }

    const audioConstraints: MediaTrackConstraints = {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };

    if (this.options.deviceId && this.options.deviceId !== 'default') {
      audioConstraints.deviceId = { exact: this.options.deviceId };
    }

    this.stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
    this.stopped = false;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.audioContext = new AudioCtx({ sampleRate: 16000 });
    if (this.audioContext.state === 'suspended') {
      await this.audioContext.resume();
    }

    this.sourceNode = this.audioContext.createMediaStreamSource(this.stream);
    this.silentGain = this.audioContext.createGain();
    this.silentGain.gain.value = 0;

    const handleFrame = (samples: Float32Array) => {
      if (this.stopped || this.muted || !this.audioContext) {
        this.options.onLevel?.(0);
        return;
      }

      this.options.onLevel?.(computeRmsLevel(samples));
      const pcm16 = downsampleFloat32ToInt16(samples, this.audioContext.sampleRate, 16000);
      if (pcm16.length > 0) {
        this.options.onAudioChunk(int16ToBase64(pcm16));
      }
    };

    if (this.audioContext.audioWorklet) {
      const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' });
      this.workletUrl = URL.createObjectURL(blob);
      await this.audioContext.audioWorklet.addModule(this.workletUrl);

      if (this.stopped) return;

      this.workletNode = new AudioWorkletNode(this.audioContext, 'pcm-capture-processor');
      this.workletNode.port.onmessage = (event) => {
        if (event.data instanceof Float32Array) {
          handleFrame(event.data);
        }
      };

      this.sourceNode.connect(this.workletNode);
      this.workletNode.connect(this.silentGain);
      this.silentGain.connect(this.audioContext.destination);
    } else {
      this.processorNode = this.audioContext.createScriptProcessor(2048, 1, 1);
      this.processorNode.onaudioprocess = (event) => {
        const channel = event.inputBuffer.getChannelData(0);
        handleFrame(new Float32Array(channel));
      };
      this.sourceNode.connect(this.processorNode);
      this.processorNode.connect(this.silentGain);
      this.silentGain.connect(this.audioContext.destination);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.stream) {
      for (const track of this.stream.getAudioTracks()) {
        track.enabled = !muted;
      }
    }
    if (muted) {
      this.options.onLevel?.(0);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.options.onLevel?.(0);

    try {
      this.workletNode?.port.close();
      this.workletNode?.disconnect();
    } catch {
      // Ignore cleanup errors
    }

    try {
      this.processorNode?.disconnect();
      this.sourceNode?.disconnect();
      this.silentGain?.disconnect();
    } catch {
      // Ignore cleanup errors
    }

    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
    }

    if (this.workletUrl) {
      URL.revokeObjectURL(this.workletUrl);
      this.workletUrl = null;
    }

    if (this.audioContext && this.audioContext.state !== 'closed') {
      await this.audioContext.close().catch(() => {});
    }

    this.workletNode = null;
    this.processorNode = null;
    this.sourceNode = null;
    this.silentGain = null;
    this.stream = null;
    this.audioContext = null;
  }
}

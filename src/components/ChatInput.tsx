import { ArrowUp, AudioLines, Loader2, Mic, MicOff, Paperclip, X } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from 'react';
import { describeMicrophoneError } from '../audio/micStreamer';
import { readFileAsAttachment, transcribeAudioWithGemini } from '../services/chatService';
import type { Attachment } from '../types/chat';
import { formatFileSize } from '../utils/formatText';

interface ChatInputProps {
  onSend: (text: string, attachments: Attachment[]) => void;
  onOpenVoiceMode: () => void;
  disabled?: boolean;
  enterToSend?: boolean;
  language?: string;
  preferredMicId?: string;
}

interface SpeechRecognitionAlternative {
  transcript: string;
}

interface SpeechRecognitionResultItem {
  isFinal: boolean;
  [index: number]: SpeechRecognitionAlternative;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultItem>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

export function ChatInput({
  onSend,
  onOpenVoiceMode,
  disabled = false,
  enterToSend = true,
  language = 'en-US',
  preferredMicId = 'default',
}: ChatInputProps) {
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const baseTextRef = useRef('');

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
  }, [text]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const canSend = !disabled && !isTranscribing && (text.trim().length > 0 || attachments.length > 0);

  const stopRecordingResources = () => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore
    }
    recognitionRef.current = null;
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    mediaStreamRef.current = null;
  };

  const submitMessage = () => {
    if (!canSend) return;
    const trimmed = text.trim();
    const outgoingText =
      trimmed.length > 0 ? trimmed : `Shared ${attachments.length} attachment${attachments.length > 1 ? 's' : ''}.`;
    onSend(outgoingText, attachments);
    setText('');
    setAttachments([]);
    setVoiceNotice(null);
    setVoiceError(null);
  };

  const handleFormSubmit = (event: FormEvent) => {
    event.preventDefault();
    submitMessage();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (enterToSend && event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submitMessage();
    }
  };

  const handleFileSelect = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;
    setVoiceError(null);

    try {
      const parsed = await Promise.all(Array.from(files).map((file) => readFileAsAttachment(file)));
      setAttachments((prev) => [...prev, ...parsed]);
    } catch (error) {
      setVoiceError(error instanceof Error ? error.message : 'Could not read selected file.');
    } finally {
      event.target.value = '';
    }
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((item) => item.id !== id));
  };

  const startLivePreviewRecognition = () => {
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    const RecognitionCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!RecognitionCtor) return;

    try {
      const recognition = new RecognitionCtor();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = language;
      recognition.onresult = (event) => {
        let combined = '';
        for (let i = 0; i < event.results.length; i += 1) {
          combined += event.results[i]?.[0]?.transcript || '';
        }
        const prefix = baseTextRef.current ? `${baseTextRef.current.trim()} ` : '';
        if (combined.trim()) {
          setText(`${prefix}${combined.trim()}`);
        }
      };
      recognition.onerror = () => {
        // Gemini server-side audio transcription remains authoritative when recording stops
      };
      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      // Ignore if speech preview cannot start
    }
  };

  const toggleDictation = async () => {
    setVoiceError(null);

    if (isRecording) {
      setIsRecording(false);
      setVoiceNotice('Transcribing speech with Gemini…');
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      } else {
        stopRecordingResources();
      }
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVoiceError('Microphone recording is not supported in this browser.');
      return;
    }

    try {
      const audioConstraints: MediaTrackConstraints = {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      };
      if (preferredMicId && preferredMicId !== 'default') {
        audioConstraints.deviceId = { exact: preferredMicId };
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
      mediaStreamRef.current = stream;
      chunksRef.current = [];
      baseTextRef.current = text;

      const preferredTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const mimeType = preferredTypes.find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        const recordedBlob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        stopRecordingResources();
        mediaRecorderRef.current = null;

        if (recordedBlob.size === 0) {
          setVoiceNotice(null);
          return;
        }

        setIsTranscribing(true);
        try {
          const transcript = await transcribeAudioWithGemini({
            audioBlob: recordedBlob,
            language,
          });
          if (transcript) {
            const prefix = baseTextRef.current ? `${baseTextRef.current.trim()} ` : '';
            setText(`${prefix}${transcript}`);
            setVoiceNotice('Transcription ready — edit before sending if needed.');
            textareaRef.current?.focus();
          } else {
            setVoiceNotice('No speech detected. Please try speaking closer to the mic.');
          }
        } catch (err) {
          setVoiceNotice(null);
          setVoiceError(
            err instanceof Error ? err.message : 'Gemini audio transcription failed.',
          );
        } finally {
          setIsTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
      setVoiceNotice(`Listening (${language})… tap mic again when done.`);
      startLivePreviewRecognition();
    } catch (error) {
      stopRecordingResources();
      setIsRecording(false);
      setVoiceNotice(null);
      setVoiceError(describeMicrophoneError(error));
    }
  };

  return (
    <div className="composer-shell">
      {attachments.length > 0 && (
        <div className="composer-attachments" aria-label="Pending attachments">
          {attachments.map((file) => (
            <div key={file.id} className="attachment-chip">
              <Paperclip size={13} aria-hidden="true" />
              <span className="attachment-chip__name">{file.name}</span>
              <span className="attachment-chip__size">{formatFileSize(file.size)}</span>
              <button
                type="button"
                className="attachment-chip__remove"
                onClick={() => removeAttachment(file.id)}
                aria-label={`Remove ${file.name}`}
              >
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      )}

      <form className="composer-form" onSubmit={handleFormSubmit}>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="sr-only"
          onChange={handleFileSelect}
          aria-label="Attach files"
        />

        <button
          type="button"
          className="composer-icon-btn"
          onClick={() => fileInputRef.current?.click()}
          aria-label="Attach file"
          title="Attach document or image for Q&A"
          disabled={disabled || isRecording}
        >
          <Paperclip size={19} />
        </button>

        <textarea
          ref={textareaRef}
          className="composer-textarea"
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Message ChatBuddy…"
          aria-label="Message ChatBuddy"
          disabled={disabled || isTranscribing}
        />

        <div className="composer-actions">
          <button
            type="button"
            className={`composer-icon-btn ${isRecording ? 'composer-icon-btn--recording' : ''}`}
            onClick={toggleDictation}
            aria-label={isRecording ? 'Stop voice recording' : 'Dictate message with Gemini'}
            aria-pressed={isRecording}
            title={isRecording ? 'Stop & transcribe' : `Voice input (${language})`}
            disabled={disabled || isTranscribing}
          >
            {isTranscribing ? (
              <Loader2 size={18} className="spin-icon" />
            ) : isRecording ? (
              <MicOff size={19} />
            ) : (
              <Mic size={19} />
            )}
          </button>

          <button
            type="button"
            className="composer-voice-mode-btn"
            onClick={onOpenVoiceMode}
            aria-label="Start two-way Gemini Live voice mode"
            title="Start two-way Voice Assistant Mode"
            disabled={disabled || isRecording || isTranscribing}
          >
            <AudioLines size={18} />
          </button>

          <button
            type="submit"
            className="send-btn"
            disabled={!canSend}
            aria-label="Send message"
            title="Send message"
          >
            <ArrowUp size={18} strokeWidth={2.4} />
          </button>
        </div>
      </form>

      <div className="composer-footer">
        {voiceError ? (
          <span className="composer-hint composer-hint--error" role="alert">
            {voiceError}
          </span>
        ) : voiceNotice ? (
          <span className="composer-hint composer-hint--accent" role="status">
            {voiceNotice}
          </span>
        ) : (
          <span className="composer-hint">
            Powered by Google Gemini • Keys stay server-side
          </span>
        )}
      </div>
    </div>
  );
}

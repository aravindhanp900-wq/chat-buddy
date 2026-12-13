import { GoogleGenAI, Modality } from '@google/genai';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const DEFAULT_LIVE_MODEL =
  process.env.GEMINI_LIVE_MODEL || 'gemini-2.5-flash-native-audio-preview-12-2025';
export const DEFAULT_TEXT_MODEL = process.env.GEMINI_TEXT_MODEL || 'gemini-3.5-flash-lite';
export const ALLOWED_VOICES = new Set([
  'Aoede',
  'Puck',
  'Charon',
  'Kore',
  'Fenrir',
  'Zephyr',
  'Leda',
  'Orus',
]);

const MAX_BODY_BYTES = 12 * 1024 * 1024; // 12 MB for document/audio attachments

export function createRateLimiter({ windowMs = 60_000, maxRequests = 30 } = {}) {
  const hits = new Map();

  return {
    check(key, now = Date.now()) {
      const recent = (hits.get(key) || []).filter((ts) => now - ts < windowMs);
      if (recent.length >= maxRequests) {
        const retryAfterMs = Math.max(1000, windowMs - (now - recent[0]));
        hits.set(key, recent);
        return { allowed: false, remaining: 0, retryAfterSeconds: Math.ceil(retryAfterMs / 1000) };
      }
      recent.push(now);
      hits.set(key, recent);
      return { allowed: true, remaining: maxRequests - recent.length, retryAfterSeconds: 0 };
    },
    reset() {
      hits.clear();
    },
  };
}

export function sanitizeLiveOptions(body = {}) {
  const requestedVoice = typeof body.voiceName === 'string' ? body.voiceName.trim() : 'Aoede';
  const voiceName = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Aoede';

  const rawLang = typeof body.language === 'string' ? body.language.trim() : 'en-US';
  const language = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(rawLang) ? rawLang : 'en-US';

  const recentContext =
    typeof body.recentContext === 'string' ? body.recentContext.trim().slice(0, 2000) : '';

  const resumptionHandle =
    typeof body.resumptionHandle === 'string' ? body.resumptionHandle.trim().slice(0, 512) : '';

  return { voiceName, language, recentContext, resumptionHandle };
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

async function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Request payload too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('Invalid JSON payload'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function getClientKey(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'local';
}

function buildSystemInstruction(language, recentContext) {
  const base =
    `You are ChatBuddy, a warm, concise, and helpful personal AI voice assistant. ` +
    `Respond naturally in ${language} unless the user switches languages. ` +
    `Keep spoken replies clear, friendly, and conversational.`;

  if (!recentContext) return base;
  return `${base}\n\nRecent conversation context:\n${recentContext}`;
}

function buildGeminiContents(history = [], prompt = '', attachments = []) {
  const contents = [];

  for (const msg of history.slice(-16)) {
    if (!msg || typeof msg.content !== 'string' || !msg.content.trim()) continue;
    contents.push({
      role: msg.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: msg.content }],
    });
  }

  const currentParts = [];
  if (Array.isArray(attachments)) {
    for (const file of attachments.slice(0, 6)) {
      if (!file || typeof file.name !== 'string') continue;
      if (typeof file.textContent === 'string' && file.textContent.trim()) {
        currentParts.push({
          text: `[Attached file: ${file.name}]\n${file.textContent.slice(0, 60_000)}`,
        });
      } else if (typeof file.base64Data === 'string' && typeof file.type === 'string') {
        currentParts.push({
          inlineData: {
            mimeType: file.type || 'application/octet-stream',
            data: file.base64Data,
          },
        });
      } else {
        currentParts.push({
          text: `[Attached file metadata: ${file.name} (${file.type || 'unknown'}, ${file.size || 0} bytes)]`,
        });
      }
    }
  }

  if (prompt.trim()) {
    currentParts.push({ text: prompt.trim() });
  }

  contents.push({
    role: 'user',
    parts: currentParts.length > 0 ? currentParts : [{ text: 'Please help with the attached file.' }],
  });

  return contents;
}

const AUTHORIZED_LOGO_CANDIDATES = [
  'brand-logo.png',
  'bmw-roundel.svg',
  'bmw-roundel.png',
  'bmw-logo.svg',
  'bmw-logo.png',
];

export function findAuthorizedLogoUrl(publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public')) {
  for (const filename of AUTHORIZED_LOGO_CANDIDATES) {
    if (fs.existsSync(path.join(publicDir, filename))) {
      return `/${filename}`;
    }
  }
  return null;
}

export function createRequestHandler({
  apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '',
  liveModel = DEFAULT_LIVE_MODEL,
  textModel = DEFAULT_TEXT_MODEL,
  aiFactory,
  rateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 40 }),
} = {}) {
  const createClient = (options = {}) => {
    if (!apiKey) {
      throw Object.assign(
        new Error('GEMINI_API_KEY is not configured on the server. Add it to .env and restart the server.'),
        { statusCode: 503 },
      );
    }
    if (aiFactory) return aiFactory({ apiKey, ...options });
    return new GoogleGenAI({ apiKey, ...options });
  };

  return async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (req.method === 'GET' && url.pathname === '/api/health') {
      sendJson(res, 200, {
        ok: true,
        configured: Boolean(apiKey),
        liveModel,
        textModel,
        voices: Array.from(ALLOWED_VOICES),
        logoUrl: findAuthorizedLogoUrl(),
      });
      return;
    }

    if (url.pathname.startsWith('/api/')) {
      const rate = rateLimiter.check(`${getClientKey(req)}:${url.pathname}`);
      if (!rate.allowed) {
        sendJson(
          res,
          429,
          { error: 'Rate limit exceeded. Please wait a moment before trying again.' },
          { 'Retry-After': String(rate.retryAfterSeconds) },
        );
        return;
      }
    }

    try {
      if (req.method === 'POST' && url.pathname === '/api/live-token') {
        const body = await readJsonBody(req);
        const { voiceName, language, recentContext, resumptionHandle } = sanitizeLiveOptions(body);
        const client = createClient({ httpOptions: { apiVersion: 'v1alpha' } });

        const now = Date.now();
        const expireTime = new Date(now + 30 * 60 * 1000).toISOString();
        const newSessionExpireTime = new Date(now + 2 * 60 * 1000).toISOString();

        const liveConfig = {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          sessionResumption: resumptionHandle ? { handle: resumptionHandle } : {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName,
              },
            },
          },
          systemInstruction: buildSystemInstruction(language, recentContext),
        };

        const token = await client.authTokens.create({
          config: {
            uses: 3,
            expireTime,
            newSessionExpireTime,
            httpOptions: { apiVersion: 'v1alpha' },
            liveConnectConstraints: {
              model: liveModel,
              config: liveConfig,
            },
            lockAdditionalFields: [
              'responseModalities',
              'speechConfig',
              'systemInstruction',
              'inputAudioTranscription',
              'outputAudioTranscription',
            ],
          },
        });

        sendJson(res, 200, {
          token: token.name,
          model: liveModel,
          apiVersion: 'v1alpha',
          voiceName,
          language,
          expireTime,
        });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/chat') {
        const body = await readJsonBody(req);
        const prompt = typeof body.prompt === 'string' ? body.prompt : '';
        const history = Array.isArray(body.history) ? body.history : [];
        const attachments = Array.isArray(body.attachments) ? body.attachments : [];
        const language = typeof body.language === 'string' ? body.language : 'en-US';

        if (!prompt.trim() && attachments.length === 0) {
          sendJson(res, 400, { error: 'A message prompt or attachment is required.' });
          return;
        }

        const client = createClient();
        const contents = buildGeminiContents(history, prompt, attachments);

        const response = await client.models.generateContent({
          model: textModel,
          contents,
          config: {
            systemInstruction:
              `You are ChatBuddy, a helpful, friendly personal AI assistant. ` +
              `Respond clearly in ${language} unless asked otherwise. ` +
              `When files or documents are attached, answer questions accurately using their contents.`,
          },
        });

        sendJson(res, 200, {
          reply: response.text || 'I could not generate a response for that request.',
          model: textModel,
        });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/api/transcribe') {
        const body = await readJsonBody(req);
        const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64 : '';
        const mimeType = typeof body.mimeType === 'string' ? body.mimeType : 'audio/webm';
        const language = typeof body.language === 'string' ? body.language : 'en-US';

        if (!audioBase64) {
          sendJson(res, 400, { error: 'Audio data is required for transcription.' });
          return;
        }

        const client = createClient();
        const response = await client.models.generateContent({
          model: textModel,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  inlineData: {
                    mimeType,
                    data: audioBase64,
                  },
                },
                {
                  text:
                    `Transcribe the spoken audio accurately in its original language (preferred locale hint: ${language}). ` +
                    `Return only the clean transcribed text without commentary or quotes. If no speech is audible, return an empty string.`,
                },
              ],
            },
          ],
        });

        sendJson(res, 200, {
          transcript: (response.text || '').trim(),
          model: textModel,
        });
        return;
      }

      sendJson(res, 404, { error: 'API route not found.' });
    } catch (error) {
      const status = typeof error?.statusCode === 'number' ? error.statusCode : 500;
      const message = error instanceof Error ? error.message : 'Unexpected server error.';
      sendJson(res, status, { error: message });
    }
  };
}

export function createAppServer(options = {}) {
  return http.createServer(createRequestHandler(options));
}

const isMainModule =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
  const port = Number(process.env.PORT || 8787);
  const server = createAppServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`[ChatBuddy API] Listening on http://127.0.0.1:${port}`);
    console.log(
      `[ChatBuddy API] GEMINI_API_KEY configured: ${Boolean(
        process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY,
      )}`,
    );
  });
}

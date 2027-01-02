const crypto = require('crypto');
const { synthesizeSpeechWithGemini } = require('./geminiService');

const MAX_SPEECH_TEXT_LENGTH = 3000;
const MAX_SPEECH_CHUNK_CHARS = 900;
const DEFAULT_SAMPLE_RATE = 24000;
const DEFAULT_CHANNELS = 1;
const DEFAULT_BITS_PER_SAMPLE = 16;
const MAX_CACHE_ENTRIES = 50;
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

const PERSONA_VOICE_MAP = Object.freeze({
  supportive: 'Aoede',
  balanced: 'Kore',
  strict: 'Charon',
});

const SUPPORTED_VOICES = new Set([
  'Aoede',
  'Kore',
  'Charon',
  'Puck',
  'Fenrir',
  'Leda',
  'Orus',
  'Zephyr',
]);

const speechCache = new Map();

/**
 * Strips markdown, code blocks, URLs, and extraneous symbols so spoken TTS sounds natural.
 * @param {string} rawText
 * @param {number} [maxLength=MAX_SPEECH_TEXT_LENGTH]
 * @returns {string}
 */
const prepareTextForSpeech = (rawText = '', maxLength = MAX_SPEECH_TEXT_LENGTH) => {
  if (rawText === undefined || rawText === null) return '';
  return String(rawText)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[*_#>~]/g, '')
    .replace(/\s+&\s+/g, ' and ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
};

/**
 * Splits a long speech script into sentence-aligned chunks under `maxChunkChars`.
 * @param {string} text
 * @param {number} [maxChunkChars=MAX_SPEECH_CHUNK_CHARS]
 * @returns {string[]}
 */
const splitTextIntoSpeechChunks = (text = '', maxChunkChars = MAX_SPEECH_CHUNK_CHARS) => {
  const clean = String(text || '').trim();
  if (!clean) return [];
  if (clean.length <= maxChunkChars) return [clean];

  const sentences = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
  const chunks = [];
  let current = '';

  for (const sentence of sentences) {
    if (!current) {
      if (sentence.length <= maxChunkChars) {
        current = sentence;
      } else {
        for (let i = 0; i < sentence.length; i += maxChunkChars) {
          chunks.push(sentence.slice(i, i + maxChunkChars).trim());
        }
      }
      continue;
    }

    if (current.length + 1 + sentence.length <= maxChunkChars) {
      current = `${current} ${sentence}`;
    } else {
      chunks.push(current);
      current = sentence.length <= maxChunkChars ? sentence : '';
      if (!current) {
        for (let i = 0; i < sentence.length; i += maxChunkChars) {
          chunks.push(sentence.slice(i, i + maxChunkChars).trim());
        }
      }
    }
  }

  if (current) chunks.push(current);
  return chunks.filter(Boolean);
};

/**
 * Resolves a valid Gemini TTS voice name from explicit voiceName or interviewer persona.
 * @param {object} [options]
 * @param {string} [options.voiceName]
 * @param {string} [options.persona='balanced']
 * @returns {string}
 */
const resolveSpeechVoice = ({ voiceName = '', persona = 'balanced' } = {}) => {
  const requested = String(voiceName || '').trim();
  if (requested && SUPPORTED_VOICES.has(requested)) {
    return requested;
  }
  const personaKey = String(persona || 'balanced').trim().toLowerCase();
  return PERSONA_VOICE_MAP[personaKey] || PERSONA_VOICE_MAP.balanced;
};

/**
 * Parses sample rate from a PCM MIME type such as `audio/L16;rate=24000`.
 * @param {string} mimeType
 * @returns {number}
 */
const parsePcmSampleRate = (mimeType = '') => {
  const match = /rate=(\d+)/i.exec(String(mimeType || ''));
  const parsed = match ? Number(match[1]) : DEFAULT_SAMPLE_RATE;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_SAMPLE_RATE;
};

/**
 * Wraps raw 16-bit PCM audio bytes in a standard 44-byte RIFF/WAV header.
 * @param {Buffer} pcmBuffer
 * @param {number} [sampleRate=DEFAULT_SAMPLE_RATE]
 * @param {number} [channels=DEFAULT_CHANNELS]
 * @param {number} [bitsPerSample=DEFAULT_BITS_PER_SAMPLE]
 * @returns {Buffer}
 */
const wrapPcmAsWav = (
  pcmBuffer,
  sampleRate = DEFAULT_SAMPLE_RATE,
  channels = DEFAULT_CHANNELS,
  bitsPerSample = DEFAULT_BITS_PER_SAMPLE
) => {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]);
};

/**
 * Normalizes raw audio returned by Gemini TTS into a browser-playable audio buffer.
 * @param {Buffer} buffer
 * @param {string} [mimeType='']
 * @returns {{ audioBuffer: Buffer, mimeType: string, sampleRate: number }}
 */
const ensurePlayableAudioBuffer = (buffer, mimeType = '') => {
  const lower = String(mimeType || '').toLowerCase();
  const sampleRate = parsePcmSampleRate(mimeType);
  if (lower.includes('audio/l16') || lower.includes('audio/pcm') || !lower.startsWith('audio/')) {
    return {
      audioBuffer: wrapPcmAsWav(buffer, sampleRate, DEFAULT_CHANNELS, DEFAULT_BITS_PER_SAMPLE),
      mimeType: 'audio/wav',
      sampleRate,
    };
  }

  return {
    audioBuffer: buffer,
    mimeType: mimeType.split(';')[0].trim() || 'audio/wav',
    sampleRate,
  };
};

/**
 * Concatenates multiple RIFF/WAV buffers (sharing PCM format) into a single WAV buffer.
 * @param {Buffer[]} wavBuffers
 * @param {number} [sampleRate=DEFAULT_SAMPLE_RATE]
 * @returns {Buffer}
 */
const concatenateWavBuffers = (wavBuffers = [], sampleRate = DEFAULT_SAMPLE_RATE) => {
  if (!Array.isArray(wavBuffers) || wavBuffers.length === 0) {
    return Buffer.alloc(0);
  }
  if (wavBuffers.length === 1) {
    return wavBuffers[0];
  }

  const pcmParts = wavBuffers.map((buf) => {
    if (
      Buffer.isBuffer(buf) &&
      buf.length > 44 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WAVE'
    ) {
      return buf.subarray(44);
    }
    return buf;
  });

  return wrapPcmAsWav(Buffer.concat(pcmParts), sampleRate, DEFAULT_CHANNELS, DEFAULT_BITS_PER_SAMPLE);
};

/**
 * Estimates audio duration in milliseconds from a WAV buffer's byte rate or PCM size.
 * @param {Buffer} audioBuffer
 * @param {string} [mimeType='audio/wav']
 * @param {number} [sampleRate=DEFAULT_SAMPLE_RATE]
 * @returns {number|null}
 */
const estimateAudioDurationMs = (
  audioBuffer,
  mimeType = 'audio/wav',
  sampleRate = DEFAULT_SAMPLE_RATE
) => {
  if (!Buffer.isBuffer(audioBuffer) || audioBuffer.length === 0) return null;

  if (
    mimeType === 'audio/wav' &&
    audioBuffer.length > 44 &&
    audioBuffer.subarray(0, 4).toString('ascii') === 'RIFF'
  ) {
    const byteRate = audioBuffer.readUInt32LE(28);
    const dataSize = audioBuffer.length - 44;
    if (byteRate > 0 && dataSize > 0) {
      return Math.round((dataSize / byteRate) * 1000);
    }
  }

  const fallbackByteRate = (sampleRate * DEFAULT_CHANNELS * DEFAULT_BITS_PER_SAMPLE) / 8;
  return fallbackByteRate > 0 ? Math.round((audioBuffer.length / fallbackByteRate) * 1000) : null;
};

const buildCacheKey = ({ text, voiceName, language }) =>
  crypto
    .createHash('sha256')
    .update(`${language}::${voiceName}::${text}`)
    .digest('hex');

const getCachedSpeech = (key) => {
  const entry = speechCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > CACHE_TTL_MS) {
    speechCache.delete(key);
    return null;
  }
  return entry.value;
};

const setCachedSpeech = (key, value) => {
  if (speechCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = speechCache.keys().next().value;
    if (oldestKey) speechCache.delete(oldestKey);
  }
  speechCache.set(key, { value, cachedAt: Date.now() });
};

const clearSpeechCache = () => {
  speechCache.clear();
};

/**
 * Generates spoken audio from text using Gemini TTS with chunking, WAV normalization,
 * duration estimation, and in-memory caching.
 *
 * @param {object} params
 * @param {string} params.text
 * @param {string} [params.voiceName='']
 * @param {string} [params.persona='balanced']
 * @param {string} [params.language='en']
 * @param {boolean} [params.useCache=true]
 * @returns {Promise<object>}
 */
const generateSpeech = async ({
  text = '',
  voiceName = '',
  persona = 'balanced',
  language = 'en',
  useCache = true,
} = {}) => {
  const cleanText = prepareTextForSpeech(text);
  if (!cleanText) {
    const error = new Error('Text is required for speech generation.');
    error.statusCode = 400;
    throw error;
  }

  const resolvedVoice = resolveSpeechVoice({ voiceName, persona });
  const resolvedLanguage = String(language || 'en').trim() || 'en';
  const cacheKey = buildCacheKey({
    text: cleanText,
    voiceName: resolvedVoice,
    language: resolvedLanguage,
  });

  if (useCache) {
    const cached = getCachedSpeech(cacheKey);
    if (cached) {
      return {
        ...cached,
        cached: true,
      };
    }
  }

  const chunks = splitTextIntoSpeechChunks(cleanText, MAX_SPEECH_CHUNK_CHARS);
  const chunkAudioBuffers = [];
  let resolvedMimeType = 'audio/wav';
  let resolvedSampleRate = DEFAULT_SAMPLE_RATE;
  let finalVoice = resolvedVoice;

  for (const chunk of chunks) {
    const rawResult = await synthesizeSpeechWithGemini({
      text: chunk,
      voiceName: resolvedVoice,
      language: resolvedLanguage,
    });

    const playable = ensurePlayableAudioBuffer(rawResult.audioBuffer, rawResult.mimeType);
    chunkAudioBuffers.push(playable.audioBuffer);
    resolvedMimeType = playable.mimeType;
    resolvedSampleRate = playable.sampleRate;
    if (rawResult.voiceName) finalVoice = rawResult.voiceName;
  }

  const combinedBuffer =
    chunkAudioBuffers.length > 1 && resolvedMimeType === 'audio/wav'
      ? concatenateWavBuffers(chunkAudioBuffers, resolvedSampleRate)
      : Buffer.concat(chunkAudioBuffers);

  const durationMs = estimateAudioDurationMs(
    combinedBuffer,
    resolvedMimeType,
    resolvedSampleRate
  );

  const result = {
    audioBuffer: combinedBuffer,
    audioBase64: combinedBuffer.toString('base64'),
    mimeType: resolvedMimeType,
    sizeBytes: combinedBuffer.length,
    durationMs,
    chunkCount: chunks.length,
    voiceName: finalVoice,
    language: resolvedLanguage,
    text: cleanText,
    provider: 'gemini-tts',
    cached: false,
    synthesizedAt: new Date().toISOString(),
  };

  if (useCache) {
    setCachedSpeech(cacheKey, result);
  }

  return result;
};

module.exports = {
  MAX_SPEECH_TEXT_LENGTH,
  MAX_SPEECH_CHUNK_CHARS,
  PERSONA_VOICE_MAP,
  SUPPORTED_VOICES,
  prepareTextForSpeech,
  splitTextIntoSpeechChunks,
  resolveSpeechVoice,
  parsePcmSampleRate,
  wrapPcmAsWav,
  ensurePlayableAudioBuffer,
  concatenateWavBuffers,
  estimateAudioDurationMs,
  clearSpeechCache,
  generateSpeech,
};

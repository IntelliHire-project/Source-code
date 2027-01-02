const { synthesizeSpeechWithGemini } = require('./geminiService');

const MAX_TTS_TEXT_LENGTH = 3000;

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

/**
 * Strips markdown, code blocks, and extraneous symbols so spoken TTS sounds natural.
 * @param {string} rawText
 * @returns {string}
 */
const prepareTextForSpeech = (rawText = '') => {
  if (rawText === undefined || rawText === null) return '';
  return String(rawText)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[*_#>~]/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TTS_TEXT_LENGTH);
};

/**
 * Resolves a valid Gemini TTS voice name from explicit voiceName or interviewer persona.
 * @param {object} [options]
 * @param {string} [options.voiceName]
 * @param {string} [options.persona='balanced']
 * @returns {string}
 */
const resolveTtsVoiceName = ({ voiceName = '', persona = 'balanced' } = {}) => {
  const requested = String(voiceName || '').trim();
  if (requested && SUPPORTED_VOICES.has(requested)) {
    return requested;
  }
  const personaKey = String(persona || 'balanced').trim().toLowerCase();
  return PERSONA_VOICE_MAP[personaKey] || PERSONA_VOICE_MAP.balanced;
};

/**
 * Parses sample rate from a PCM MIME type such as `audio/L16;rate=24000` or `audio/pcm;rate=24000`.
 * @param {string} mimeType
 * @returns {number}
 */
const parsePcmSampleRate = (mimeType = '') => {
  const match = /rate=(\d+)/i.exec(String(mimeType || ''));
  const parsed = match ? Number(match[1]) : 24000;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 24000;
};

/**
 * Wraps raw 16-bit PCM audio bytes in a standard 44-byte RIFF/WAV header
 * so browsers can play it natively via HTMLAudioElement.
 * @param {Buffer} pcmBuffer
 * @param {number} [sampleRate=24000]
 * @param {number} [channels=1]
 * @param {number} [bitsPerSample=16]
 * @returns {Buffer}
 */
const wrapPcmAsWav = (pcmBuffer, sampleRate = 24000, channels = 1, bitsPerSample = 16) => {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM format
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
 * @param {string} mimeType
 * @returns {{ audioBuffer: Buffer, mimeType: string }}
 */
const ensurePlayableAudioBuffer = (buffer, mimeType = '') => {
  const lower = String(mimeType || '').toLowerCase();
  if (lower.includes('audio/l16') || lower.includes('audio/pcm') || !lower.startsWith('audio/')) {
    const sampleRate = parsePcmSampleRate(mimeType);
    return {
      audioBuffer: wrapPcmAsWav(buffer, sampleRate, 1, 16),
      mimeType: 'audio/wav',
    };
  }

  return {
    audioBuffer: buffer,
    mimeType: mimeType.split(';')[0].trim() || 'audio/wav',
  };
};

/**
 * Synthesizes spoken interview audio from text via Gemini Text-to-Speech.
 *
 * @param {object} params
 * @param {string} params.text
 * @param {string} [params.voiceName]
 * @param {string} [params.persona='balanced']
 * @param {string} [params.language='en']
 * @returns {Promise<object>}
 */
const synthesizeInterviewSpeech = async ({
  text = '',
  voiceName = '',
  persona = 'balanced',
  language = 'en',
} = {}) => {
  const cleanText = prepareTextForSpeech(text);
  if (!cleanText) {
    const error = new Error('Text is required for text-to-speech synthesis.');
    error.statusCode = 400;
    throw error;
  }

  const resolvedVoice = resolveTtsVoiceName({ voiceName, persona });
  const resolvedLanguage = String(language || 'en').trim() || 'en';

  const rawResult = await synthesizeSpeechWithGemini({
    text: cleanText,
    voiceName: resolvedVoice,
    language: resolvedLanguage,
  });

  const playable = ensurePlayableAudioBuffer(rawResult.audioBuffer, rawResult.mimeType);

  return {
    audioBuffer: playable.audioBuffer,
    audioBase64: playable.audioBuffer.toString('base64'),
    mimeType: playable.mimeType,
    sizeBytes: playable.audioBuffer.length,
    voiceName: rawResult.voiceName || resolvedVoice,
    language: resolvedLanguage,
    text: cleanText,
    provider: 'gemini-tts',
    synthesizedAt: new Date().toISOString(),
  };
};

module.exports = {
  MAX_TTS_TEXT_LENGTH,
  PERSONA_VOICE_MAP,
  SUPPORTED_VOICES,
  prepareTextForSpeech,
  resolveTtsVoiceName,
  parsePcmSampleRate,
  wrapPcmAsWav,
  ensurePlayableAudioBuffer,
  synthesizeInterviewSpeech,
};

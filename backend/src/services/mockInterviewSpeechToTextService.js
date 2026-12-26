const { transcribeAudioWithGemini } = require('./geminiService');
const { hasValidAudioBuffer, normalizeBaseMimeType } = require('./mockInterviewAudioService');
const { sanitizeTextResponse, analyzeResponseText } = require('./mockInterviewResponseCaptureService');

const GEMINI_AUDIO_MIME_MAP = Object.freeze({
  'audio/webm': 'audio/webm',
  'video/webm': 'audio/webm',
  'audio/ogg': 'audio/ogg',
  'application/ogg': 'audio/ogg',
  'audio/opus': 'audio/ogg',
  'audio/mp4': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'audio/x-m4a': 'audio/mp4',
  'audio/mpeg': 'audio/mpeg',
  'audio/mp3': 'audio/mpeg',
  'audio/wav': 'audio/wav',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/aac': 'audio/aac',
});

const resolveGeminiAudioMimeType = (mimeType = '') => {
  const normalized = normalizeBaseMimeType(mimeType);
  return GEMINI_AUDIO_MIME_MAP[normalized] || 'audio/webm';
};

/**
 * Transcribes a mock interview audio buffer into clean plain text via Gemini Speech-to-Text.
 *
 * @param {object} params
 * @param {Buffer} params.buffer
 * @param {string} [params.mimeType='audio/webm']
 * @param {string} [params.language='en']
 * @param {string} [params.questionText='']
 * @param {string} [params.roleTitle='']
 * @returns {Promise<object>}
 */
const transcribeInterviewAudio = async ({
  buffer,
  mimeType = 'audio/webm',
  language = 'en',
  questionText = '',
  roleTitle = '',
} = {}) => {
  if (!hasValidAudioBuffer(buffer, mimeType)) {
    const error = new Error('Uploaded file is empty or not a valid audio recording.');
    error.statusCode = 400;
    throw error;
  }

  const resolvedMimeType = resolveGeminiAudioMimeType(mimeType);
  const { transcript: rawTranscript } = await transcribeAudioWithGemini({
    buffer,
    mimeType: resolvedMimeType,
    language: language || 'en',
    questionText,
    roleTitle,
  });

  const transcript = sanitizeTextResponse(rawTranscript || '').trim();
  const metrics = analyzeResponseText(transcript);

  return {
    transcript,
    wordCount: metrics.wordCount,
    characterCount: metrics.characterCount,
    mimeType: resolvedMimeType,
    provider: 'gemini-stt',
    transcribedAt: new Date().toISOString(),
  };
};

module.exports = {
  resolveGeminiAudioMimeType,
  transcribeInterviewAudio,
};

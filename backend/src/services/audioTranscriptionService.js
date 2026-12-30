const fs = require('fs');
const path = require('path');
const { transcribeAudioWithGemini } = require('./geminiService');
const {
  hasValidAudioBuffer,
  normalizeBaseMimeType,
  resolveLocalAudioFilePath,
} = require('./mockInterviewAudioService');
const { sanitizeTextResponse, analyzeResponseText } = require('./mockInterviewResponseCaptureService');
const {
  normalizeTranscriptText,
  processTranscript,
} = require('./mockInterviewTranscriptService');

const MAX_TRANSCRIPTION_AUDIO_BYTES = 25 * 1024 * 1024; // 25 MB

const SUPPORTED_TRANSCRIPTION_MIME_MAP = Object.freeze({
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

const EXTENSION_TO_MIME = Object.freeze({
  '.webm': 'audio/webm',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.mp4': 'audio/mp4',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.aac': 'audio/aac',
});

/**
 * Checks whether a MIME type is supported for audio transcription.
 * @param {string} mimeType
 * @returns {boolean}
 */
const isSupportedAudioMimeType = (mimeType = '') => {
  const normalized = normalizeBaseMimeType(mimeType);
  return Object.prototype.hasOwnProperty.call(SUPPORTED_TRANSCRIPTION_MIME_MAP, normalized);
};

/**
 * Resolves a canonical MIME type supported by the transcription provider.
 * @param {string} [mimeType='']
 * @param {string} [filename='']
 * @returns {string}
 */
const resolveTranscriptionMimeType = (mimeType = '', filename = '') => {
  const normalized = normalizeBaseMimeType(mimeType);
  if (SUPPORTED_TRANSCRIPTION_MIME_MAP[normalized]) {
    return SUPPORTED_TRANSCRIPTION_MIME_MAP[normalized];
  }
  const ext = path.extname(String(filename || '')).toLowerCase();
  if (ext && EXTENSION_TO_MIME[ext]) {
    return EXTENSION_TO_MIME[ext];
  }
  return 'audio/webm';
};

/**
 * Validates an audio buffer and MIME type before sending to the transcription provider.
 * @param {object} params
 * @param {Buffer} params.buffer
 * @param {string} [params.mimeType='audio/webm']
 * @param {number} [params.maxBytes=MAX_TRANSCRIPTION_AUDIO_BYTES]
 */
const validateAudioForTranscription = ({
  buffer,
  mimeType = 'audio/webm',
  maxBytes = MAX_TRANSCRIPTION_AUDIO_BYTES,
} = {}) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    const error = new Error('Audio buffer is empty or missing.');
    error.statusCode = 400;
    throw error;
  }

  if (buffer.length > maxBytes) {
    const error = new Error(
      `Audio file exceeds the maximum allowed transcription size of ${Math.round(maxBytes / (1024 * 1024))}MB.`
    );
    error.statusCode = 400;
    throw error;
  }

  if (!hasValidAudioBuffer(buffer, mimeType)) {
    const error = new Error('Uploaded file is empty or not a valid audio recording.');
    error.statusCode = 400;
    throw error;
  }
};

/**
 * Cleans raw transcription output (removes stray markdown code fences, speaker labels,
 * timestamps, and normalizes whitespace).
 * @param {string} rawText
 * @returns {string}
 */
const cleanTranscriptText = (rawText = '') => normalizeTranscriptText(rawText);

/**
 * Computes transcript metrics including word count, character count, and speaking rate (WPM).
 * @param {string} transcript
 * @param {number|null} [durationMs=null]
 * @returns {object}
 */
const computeTranscriptMetrics = (transcript = '', durationMs = null) => {
  const base = analyzeResponseText(transcript);
  const parsedDurationMs =
    durationMs !== undefined && durationMs !== null && Number.isFinite(Number(durationMs))
      ? Math.max(0, Number(durationMs))
      : null;

  const estimatedWpm =
    parsedDurationMs && parsedDurationMs > 0 && base.wordCount > 0
      ? Math.round((base.wordCount / parsedDurationMs) * 60000)
      : null;

  return {
    wordCount: base.wordCount,
    characterCount: base.characterCount,
    lineCount: base.lineCount,
    isEmpty: base.isEmpty,
    durationMs: parsedDurationMs,
    estimatedWpm,
  };
};

/**
 * Transcribes an in-memory audio Buffer using Gemini Speech-to-Text.
 *
 * @param {object} params
 * @param {Buffer} params.buffer
 * @param {string} [params.mimeType='audio/webm']
 * @param {string} [params.filename='']
 * @param {string} [params.language='en']
 * @param {string} [params.questionText='']
 * @param {string} [params.roleTitle='']
 * @param {number|null} [params.durationMs=null]
 * @returns {Promise<object>}
 */
const transcribeAudioBuffer = async ({
  buffer,
  mimeType = 'audio/webm',
  filename = '',
  language = 'en',
  questionText = '',
  roleTitle = '',
  durationMs = null,
  removeFillers = false,
} = {}) => {
  const resolvedMimeType = resolveTranscriptionMimeType(mimeType, filename);
  validateAudioForTranscription({ buffer, mimeType: resolvedMimeType });

  const { transcript: rawTranscript } = await transcribeAudioWithGemini({
    buffer,
    mimeType: resolvedMimeType,
    language: String(language || 'en').trim() || 'en',
    questionText,
    roleTitle,
  });

  const processed = processTranscript({
    rawText: rawTranscript,
    durationMs,
    questionText,
    roleTitle,
    removeFillers,
  });

  return {
    transcript: processed.processedTranscript,
    rawTranscript: processed.rawTranscript,
    wordCount: processed.wordCount,
    characterCount: processed.characterCount,
    isEmpty: processed.isEmpty,
    estimatedWpm: processed.estimatedWpm,
    durationMs: processed.durationMs,
    language: String(language || 'en').trim() || 'en',
    mimeType: resolvedMimeType,
    sizeBytes: buffer.length,
    provider: 'gemini-stt',
    transcribedAt: new Date().toISOString(),
    transcriptAnalysis: {
      sentenceCount: processed.sentenceCount,
      averageWordsPerSentence: processed.averageWordsPerSentence,
      paceLabel: processed.paceLabel,
      fillerCount: processed.fillerCount,
      fillerRatePercent: processed.fillerRatePercent,
      topFillers: processed.topFillers,
      matchedKeywords: processed.matchedKeywords,
      keywordMatchCount: processed.keywordMatchCount,
      clarityScore: processed.clarityScore,
      meetsMinLength: processed.meetsMinLength,
      warnings: processed.warnings,
      processedAt: processed.processedAt,
    },
  };
};

/**
 * Transcribes an audio file stored on local disk.
 *
 * @param {object} params
 * @param {string} params.filePath
 * @param {string} [params.mimeType]
 * @param {string} [params.language='en']
 * @param {string} [params.questionText='']
 * @param {string} [params.roleTitle='']
 * @param {number|null} [params.durationMs=null]
 * @returns {Promise<object>}
 */
const transcribeAudioFile = async ({
  filePath,
  mimeType = '',
  language = 'en',
  questionText = '',
  roleTitle = '',
  durationMs = null,
} = {}) => {
  if (!filePath || typeof filePath !== 'string') {
    const error = new Error('A valid audio filePath is required.');
    error.statusCode = 400;
    throw error;
  }

  let buffer;
  try {
    buffer = await fs.promises.readFile(filePath);
  } catch (err) {
    const error = new Error(
      err.code === 'ENOENT'
        ? 'Audio file could not be found on disk.'
        : `Failed to read audio file: ${err.message}`
    );
    error.statusCode = err.code === 'ENOENT' ? 404 : 500;
    throw error;
  }

  const resolvedMimeType = resolveTranscriptionMimeType(mimeType, filePath);
  return transcribeAudioBuffer({
    buffer,
    mimeType: resolvedMimeType,
    filename: filePath,
    language,
    questionText,
    roleTitle,
    durationMs,
  });
};

/**
 * Fetches an audio file from a remote URL (e.g. Cloudinary) and transcribes it.
 *
 * @param {object} params
 * @param {string} params.url
 * @param {string} [params.mimeType='audio/webm']
 * @param {string} [params.language='en']
 * @param {string} [params.questionText='']
 * @param {string} [params.roleTitle='']
 * @param {number|null} [params.durationMs=null]
 * @returns {Promise<object>}
 */
const transcribeAudioUrl = async ({
  url,
  mimeType = '',
  language = 'en',
  questionText = '',
  roleTitle = '',
  durationMs = null,
} = {}) => {
  if (!url || typeof url !== 'string' || !/^https?:\/\//i.test(url.trim())) {
    const error = new Error('A valid HTTP(S) audio URL is required.');
    error.statusCode = 400;
    throw error;
  }

  const response = await fetch(url);
  if (!response.ok) {
    const error = new Error(`Failed to fetch remote audio (HTTP ${response.status}).`);
    error.statusCode = response.status >= 400 && response.status < 500 ? 404 : 502;
    throw error;
  }

  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const contentType = response.headers.get('content-type') || mimeType;
  const resolvedMimeType = resolveTranscriptionMimeType(contentType, url);

  return transcribeAudioBuffer({
    buffer,
    mimeType: resolvedMimeType,
    filename: url,
    language,
    questionText,
    roleTitle,
    durationMs,
  });
};

/**
 * Transcribes a previously stored interview audio asset (Cloudinary or local disk).
 *
 * @param {object} params
 * @param {object} params.audioMeta - Stored audio metadata ({ storageProvider, url, publicId, mimeType, durationMs })
 * @param {string} [params.language='en']
 * @param {string} [params.questionText='']
 * @param {string} [params.roleTitle='']
 * @returns {Promise<object>}
 */
const transcribeStoredInterviewAudio = async ({
  audioMeta,
  language = 'en',
  questionText = '',
  roleTitle = '',
} = {}) => {
  if (!audioMeta || typeof audioMeta !== 'object') {
    const error = new Error('No stored audio recording found for this question.');
    error.statusCode = 404;
    throw error;
  }

  const durationMs = audioMeta.durationMs ?? null;

  if (audioMeta.storageProvider === 'cloudinary' && audioMeta.url) {
    return transcribeAudioUrl({
      url: audioMeta.url,
      mimeType: audioMeta.mimeType || 'audio/webm',
      language,
      questionText,
      roleTitle,
      durationMs,
    });
  }

  if (audioMeta.storageProvider === 'local' && audioMeta.publicId) {
    const localPath = resolveLocalAudioFilePath(audioMeta.publicId);
    if (!localPath) {
      const error = new Error('Could not resolve stored local audio file path.');
      error.statusCode = 404;
      throw error;
    }
    return transcribeAudioFile({
      filePath: localPath,
      mimeType: audioMeta.mimeType || 'audio/webm',
      language,
      questionText,
      roleTitle,
      durationMs,
    });
  }

  const error = new Error('Stored audio metadata does not reference a readable audio source.');
  error.statusCode = 404;
  throw error;
};

module.exports = {
  MAX_TRANSCRIPTION_AUDIO_BYTES,
  SUPPORTED_TRANSCRIPTION_MIME_MAP,
  isSupportedAudioMimeType,
  resolveTranscriptionMimeType,
  validateAudioForTranscription,
  cleanTranscriptText,
  computeTranscriptMetrics,
  transcribeAudioBuffer,
  transcribeAudioFile,
  transcribeAudioUrl,
  transcribeStoredInterviewAudio,
};

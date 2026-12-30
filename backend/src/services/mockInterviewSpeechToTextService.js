const {
  resolveTranscriptionMimeType,
  transcribeAudioBuffer,
  transcribeStoredInterviewAudio,
} = require('./audioTranscriptionService');

const resolveGeminiAudioMimeType = (mimeType = '') => resolveTranscriptionMimeType(mimeType);

/**
 * Transcribes a mock interview audio buffer into clean plain text via the Audio Transcription Service.
 *
 * @param {object} params
 * @param {Buffer} params.buffer
 * @param {string} [params.mimeType='audio/webm']
 * @param {string} [params.language='en']
 * @param {string} [params.questionText='']
 * @param {string} [params.roleTitle='']
 * @param {number|null} [params.durationMs=null]
 * @returns {Promise<object>}
 */
const transcribeInterviewAudio = async ({
  buffer,
  mimeType = 'audio/webm',
  language = 'en',
  questionText = '',
  roleTitle = '',
  durationMs = null,
  removeFillers = false,
} = {}) =>
  transcribeAudioBuffer({
    buffer,
    mimeType,
    language,
    questionText,
    roleTitle,
    durationMs,
    removeFillers,
  });

module.exports = {
  resolveGeminiAudioMimeType,
  transcribeInterviewAudio,
  transcribeStoredInterviewAudio,
};

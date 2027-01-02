const {
  MAX_SPEECH_TEXT_LENGTH,
  PERSONA_VOICE_MAP,
  SUPPORTED_VOICES,
  prepareTextForSpeech,
  resolveSpeechVoice,
  parsePcmSampleRate,
  wrapPcmAsWav,
  ensurePlayableAudioBuffer,
  generateSpeech,
} = require('./speechGenerationService');

const MAX_TTS_TEXT_LENGTH = MAX_SPEECH_TEXT_LENGTH;

const resolveTtsVoiceName = ({ voiceName = '', persona = 'balanced' } = {}) =>
  resolveSpeechVoice({ voiceName, persona });

/**
 * Synthesizes spoken interview audio from text via the Speech Generation Service.
 *
 * @param {object} params
 * @param {string} params.text
 * @param {string} [params.voiceName='']
 * @param {string} [params.persona='balanced']
 * @param {string} [params.language='en']
 * @param {boolean} [params.useCache=true]
 * @returns {Promise<object>}
 */
const synthesizeInterviewSpeech = async ({
  text = '',
  voiceName = '',
  persona = 'balanced',
  language = 'en',
  useCache = true,
} = {}) =>
  generateSpeech({
    text,
    voiceName,
    persona,
    language,
    useCache,
  });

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

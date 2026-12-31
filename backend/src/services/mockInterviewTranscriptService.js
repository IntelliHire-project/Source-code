const {
  sanitizeTextResponse,
  analyzeResponseText,
} = require('./mockInterviewResponseCaptureService');

const FILLER_PHRASES = Object.freeze([
  'you know',
  'i mean',
  'sort of',
  'kind of',
  'so yeah',
  'basically',
  'actually',
  'literally',
  'um',
  'uh',
  'er',
  'ah',
  'like',
  'right',
]);

const HESITATION_REMOVAL_PATTERN =
  /\b(?:um+|uh+|er+|ah+)\b[,.\s]*|(?:\b(?:you know|i mean|so yeah)\b[,.\s]*)/gi;

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'your', 'have', 'what',
  'when', 'where', 'which', 'how', 'why', 'who', 'are', 'was', 'were', 'will',
  'would', 'could', 'should', 'can', 'into', 'about', 'using', 'used', 'use',
  'explain', 'describe', 'discuss', 'walk', 'through', 'tell', 'give', 'example',
  'approach', 'situation', 'handle', 'design', 'implement', 'system', 'interview',
]);

/**
 * Cleans and normalizes raw speech-to-text output by removing markdown fences,
 * speaker labels, inline timestamps, and excess whitespace/punctuation.
 *
 * @param {string} rawText
 * @param {object} [options]
 * @param {boolean} [options.removeFillers=false]
 * @returns {string}
 */
const normalizeTranscriptText = (rawText = '', { removeFillers = false } = {}) => {
  if (rawText === undefined || rawText === null) return '';

  let text = String(rawText)
    .replace(/```[a-z]*\s*/gi, '')
    .replace(/```/g, '')
    // Strip common STT timestamps like [00:12], (0:05), or 00:12:34 -
    .replace(/\[\s*\d{1,2}:\d{2}(?::\d{2})?\s*\]/g, ' ')
    .replace(/\(\s*\d{1,2}:\d{2}(?::\d{2})?\s*\)/g, ' ')
    .replace(/^\s*\d{1,2}:\d{2}(?::\d{2})?\s*[-–—:]\s*/gm, '')
    // Strip speaker prefixes at start of lines
    .replace(/^\s*(?:candidate|speaker\s*\d*|interviewer|transcript)\s*:\s*/gim, '')
    .trim();

  if (removeFillers) {
    text = text.replace(HESITATION_REMOVAL_PATTERN, ' ');
  }

  text = sanitizeTextResponse(text)
    // Collapse multiple spaces/tabs on the same line
    .replace(/[ \t]{2,}/g, ' ')
    // Remove space before punctuation
    .replace(/\s+([,.;!?])/g, '$1')
    // Collapse repeated punctuation like ",," or ".." (keep ellipsis "...")
    .replace(/([,;!?])\1+/g, '$1')
    // Ensure a space after sentence-ending punctuation without splitting dotted identifiers like Node.js
    .replace(/([!?])([A-Za-z])/g, '$1 $2')
    .replace(
      /\.(?!(?:js|ts|jsx|tsx|py|go|rb|css|html|json|sql|io|ai|com|org|net|dev)\b)([A-Za-z])/gi,
      '. $1'
    )
    .trim();

  if (!text) return '';

  // Capitalize the first character of the transcript and after sentence boundaries
  text = text.replace(/(^\s*[a-z])|([.!?]\s+[a-z])/g, (match) => match.toUpperCase());

  return text;
};

/**
 * Counts filler words and phrases in a transcript.
 *
 * @param {string} text
 * @returns {{ fillerCount: number, fillerRatePercent: number, topFillers: Array<{ phrase: string, count: number }> }}
 */
const analyzeFillerWords = (text = '') => {
  const clean = String(text || '').trim();
  if (!clean) {
    return { fillerCount: 0, fillerRatePercent: 0, topFillers: [] };
  }

  const words = clean.split(/\s+/).filter(Boolean);
  const totalWords = words.length;
  const lower = clean.toLowerCase();

  const counts = [];
  let fillerCount = 0;

  for (const phrase of FILLER_PHRASES) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const regex = new RegExp(`\\b${escaped}\\b`, 'gi');
    const matches = lower.match(regex);
    if (matches && matches.length > 0) {
      fillerCount += matches.length;
      counts.push({ phrase, count: matches.length });
    }
  }

  counts.sort((a, b) => b.count - a.count);
  const fillerRatePercent =
    totalWords > 0 ? Number(((fillerCount / totalWords) * 100).toFixed(1)) : 0;

  return {
    fillerCount,
    fillerRatePercent,
    topFillers: counts.slice(0, 5),
  };
};

/**
 * Segments a transcript into sentences and computes sentence metrics.
 *
 * @param {string} text
 * @returns {{ sentences: string[], sentenceCount: number, averageWordsPerSentence: number }}
 */
const segmentTranscriptSentences = (text = '') => {
  const clean = String(text || '').trim();
  if (!clean) {
    return { sentences: [], sentenceCount: 0, averageWordsPerSentence: 0 };
  }

  const sentences = clean
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const sentenceCount = sentences.length;
  const totalWords = clean.split(/\s+/).filter(Boolean).length;
  const averageWordsPerSentence =
    sentenceCount > 0 ? Number((totalWords / sentenceCount).toFixed(1)) : 0;

  return {
    sentences,
    sentenceCount,
    averageWordsPerSentence,
  };
};

/**
 * Classifies speaking pace from words-per-minute (WPM).
 *
 * @param {number|null} wpm
 * @returns {'unknown'|'slow'|'conversational'|'fast'}
 */
const classifySpeakingPace = (wpm) => {
  if (wpm === null || wpm === undefined || !Number.isFinite(Number(wpm)) || Number(wpm) <= 0) {
    return 'unknown';
  }
  const value = Number(wpm);
  if (value < 105) return 'slow';
  if (value <= 160) return 'conversational';
  return 'fast';
};

/**
 * Extracts domain/question keywords present in the transcript.
 *
 * @param {string} transcript
 * @param {object} [context]
 * @param {string} [context.questionText='']
 * @param {string} [context.roleTitle='']
 * @param {string[]} [context.keywords=[]]
 * @returns {{ matchedKeywords: string[], keywordMatchCount: number }}
 */
const extractMatchedKeywords = (
  transcript = '',
  { questionText = '', roleTitle = '', keywords = [] } = {}
) => {
  const lowerTranscript = String(transcript || '').toLowerCase();
  if (!lowerTranscript.trim()) {
    return { matchedKeywords: [], keywordMatchCount: 0 };
  }

  const contextTokens = `${questionText} ${roleTitle}`
    .toLowerCase()
    .split(/[^a-z0-9+#.]+/)
    .map((t) => t.replace(/^\.+|\.+$/g, ''))
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));

  const explicitKeywords = Array.isArray(keywords)
    ? keywords.map((k) => String(k || '').trim().toLowerCase()).filter(Boolean)
    : [];

  const candidateTerms = [...new Set([...explicitKeywords, ...contextTokens])];
  const matchedKeywords = candidateTerms.filter((term) => {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(lowerTranscript);
  });

  return {
    matchedKeywords: matchedKeywords.slice(0, 12),
    keywordMatchCount: matchedKeywords.length,
  };
};

/**
 * Processes a raw candidate transcript into a normalized transcript with fluency,
 * pacing, filler-word, keyword-alignment, and clarity diagnostics.
 *
 * @param {object} params
 * @param {string} params.rawText
 * @param {number|null} [params.durationMs=null]
 * @param {string} [params.questionText='']
 * @param {string} [params.roleTitle='']
 * @param {string[]} [params.keywords=[]]
 * @param {boolean} [params.removeFillers=false]
 * @returns {object}
 */
const processTranscript = ({
  rawText = '',
  durationMs = null,
  questionText = '',
  roleTitle = '',
  keywords = [],
  removeFillers = false,
} = {}) => {
  const rawTranscript = sanitizeTextResponse(rawText).trim();
  const processedTranscript = normalizeTranscriptText(rawTranscript, { removeFillers });
  const textMetrics = analyzeResponseText(processedTranscript);

  const parsedDurationMs =
    durationMs !== undefined && durationMs !== null && Number.isFinite(Number(durationMs))
      ? Math.max(0, Number(durationMs))
      : null;

  const estimatedWpm =
    parsedDurationMs && parsedDurationMs > 0 && textMetrics.wordCount > 0
      ? Math.round((textMetrics.wordCount / parsedDurationMs) * 60000)
      : null;

  const paceLabel = classifySpeakingPace(estimatedWpm);
  const fillerStats = analyzeFillerWords(rawTranscript);
  const sentenceStats = segmentTranscriptSentences(processedTranscript);
  const keywordStats = extractMatchedKeywords(processedTranscript, {
    questionText,
    roleTitle,
    keywords,
  });

  const warnings = [];
  if (textMetrics.isEmpty) {
    warnings.push('No spoken content was detected in the transcript.');
  } else {
    if (!textMetrics.meetsMinLength) {
      warnings.push(
        `Response is brief (${textMetrics.wordCount} words). Aim for at least ${textMetrics.minWordThreshold} words with concrete examples.`
      );
    }
    if (fillerStats.fillerRatePercent >= 6 && fillerStats.fillerCount >= 3) {
      warnings.push(
        `Frequent filler words detected (${fillerStats.fillerCount}, ${fillerStats.fillerRatePercent}% of words).`
      );
    }
    if (paceLabel === 'fast') {
      warnings.push(`Speaking pace is fast (${estimatedWpm} WPM). Slowing down slightly can improve clarity.`);
    } else if (paceLabel === 'slow') {
      warnings.push(`Speaking pace is slow (${estimatedWpm} WPM). A slightly brisker pace can project confidence.`);
    }
  }

  let clarityScore = 0;
  if (!textMetrics.isEmpty) {
    clarityScore = 70;
    if (textMetrics.meetsMinLength) clarityScore += 12;
    if (sentenceStats.sentenceCount >= 2) clarityScore += 6;
    if (keywordStats.keywordMatchCount >= 1) clarityScore += 6;
    if (paceLabel === 'conversational') clarityScore += 6;
    if (fillerStats.fillerRatePercent >= 6) clarityScore -= 10;
    else if (fillerStats.fillerRatePercent >= 3) clarityScore -= 4;
    clarityScore = Math.max(20, Math.min(100, Math.round(clarityScore)));
  }

  return {
    rawTranscript,
    processedTranscript,
    wordCount: textMetrics.wordCount,
    characterCount: textMetrics.characterCount,
    lineCount: textMetrics.lineCount,
    sentenceCount: sentenceStats.sentenceCount,
    averageWordsPerSentence: sentenceStats.averageWordsPerSentence,
    sentences: sentenceStats.sentences,
    isEmpty: textMetrics.isEmpty,
    meetsMinLength: textMetrics.meetsMinLength,
    durationMs: parsedDurationMs,
    estimatedWpm,
    paceLabel,
    fillerCount: fillerStats.fillerCount,
    fillerRatePercent: fillerStats.fillerRatePercent,
    topFillers: fillerStats.topFillers,
    matchedKeywords: keywordStats.matchedKeywords,
    keywordMatchCount: keywordStats.keywordMatchCount,
    clarityScore,
    warnings,
    processedAt: new Date().toISOString(),
  };
};

module.exports = {
  FILLER_PHRASES,
  normalizeTranscriptText,
  analyzeFillerWords,
  segmentTranscriptSentences,
  classifySpeakingPace,
  extractMatchedKeywords,
  processTranscript,
};

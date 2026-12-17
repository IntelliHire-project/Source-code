const db = require('../config/db');

const inMemorySessionResponses = new Map();

const formatResponseRow = (row) => {
  if (!row) return null;

  return {
    id: row.id !== undefined && row.id !== null ? Number(row.id) : null,
    sessionId: Number(row.session_id),
    userId: row.user_id !== null && row.user_id !== undefined ? Number(row.user_id) : null,
    questionIndex: Number(row.question_index) || 0,
    questionId: row.question_id || null,
    questionTitle: row.question_title || null,
    topic: row.topic || null,
    answerText: row.answer_text || '',
    captureStatus: row.capture_status || 'unanswered',
    inputMode: row.input_mode || 'text',
    wordCount: Number(row.word_count) || 0,
    characterCount: Number(row.character_count) || 0,
    lineCount: Number(row.line_count) || 0,
    timeSpentSeconds: Number(row.time_spent_seconds) || 0,
    revisionCount: Number(row.revision_count) || 0,
    isSkipped: Boolean(row.is_skipped),
    startedAt: row.started_at || null,
    submittedAt: row.submitted_at || null,
    lastUpdatedAt: row.last_updated_at || row.updated_at || new Date().toISOString(),
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || new Date().toISOString(),
  };
};

const toInMemoryRecord = (session, rec) => ({
  id: null,
  sessionId: Number(session.id),
  userId: session.userId !== null && session.userId !== undefined ? Number(session.userId) : null,
  questionIndex: Number(rec.questionIndex) || 0,
  questionId: rec.questionId !== undefined && rec.questionId !== null ? String(rec.questionId) : null,
  questionTitle: rec.questionTitle || `Question ${(Number(rec.questionIndex) || 0) + 1}`,
  topic: rec.topic || 'Core Competency',
  answerText: rec.answerText || '',
  captureStatus: rec.captureStatus || 'unanswered',
  inputMode: rec.inputMode || session.interviewMode || 'text',
  wordCount: Number(rec.wordCount) || 0,
  characterCount: Number(rec.characterCount) || 0,
  lineCount: Number(rec.lineCount) || 0,
  timeSpentSeconds: Number(rec.timeSpentSeconds) || 0,
  revisionCount: Number(rec.revisionCount) || 0,
  isSkipped: Boolean(rec.isSkipped),
  startedAt: rec.startedAt || null,
  submittedAt: rec.submittedAt || null,
  lastUpdatedAt: rec.lastUpdatedAt || new Date().toISOString(),
  createdAt: rec.startedAt || rec.lastUpdatedAt || new Date().toISOString(),
  updatedAt: rec.lastUpdatedAt || new Date().toISOString(),
});

const saveInMemorySessionResponses = (sessionId, records = []) => {
  const key = String(sessionId);
  const existingMap = new Map(
    (inMemorySessionResponses.get(key) || []).map((item) => [item.questionIndex, item])
  );
  for (const item of records) {
    existingMap.set(item.questionIndex, item);
  }
  const sorted = Array.from(existingMap.values()).sort(
    (a, b) => a.questionIndex - b.questionIndex
  );
  inMemorySessionResponses.set(key, sorted);
  return sorted;
};

/**
 * Bulk-upserts normalized interview response records for a session into
 * `mock_interview_responses` (with safe in-memory fallback).
 */
const upsertInterviewResponses = async (session, executor = db) => {
  if (!session || !session.id) return [];

  const recordsMap =
    session.responseRecords && typeof session.responseRecords === 'object'
      ? session.responseRecords
      : {};
  const entries = Object.values(recordsMap)
    .filter((rec) => rec && typeof rec === 'object')
    .sort((a, b) => Number(a.questionIndex) - Number(b.questionIndex));

  if (entries.length === 0) return [];

  const inMemoryFormatted = entries.map((rec) => toInMemoryRecord(session, rec));

  try {
    const valuePlaceholders = [];
    const params = [];
    let paramIndex = 1;

    for (const item of inMemoryFormatted) {
      valuePlaceholders.push(
        `($${paramIndex}, $${paramIndex + 1}, $${paramIndex + 2}, $${paramIndex + 3}, $${paramIndex + 4}, $${paramIndex + 5}, $${paramIndex + 6}, $${paramIndex + 7}, $${paramIndex + 8}, $${paramIndex + 9}, $${paramIndex + 10}, $${paramIndex + 11}, $${paramIndex + 12}, $${paramIndex + 13}, $${paramIndex + 14}, $${paramIndex + 15}, $${paramIndex + 16}, $${paramIndex + 17}, NOW(), NOW())`
      );
      params.push(
        item.sessionId,
        item.userId,
        item.questionIndex,
        item.questionId,
        item.questionTitle,
        item.topic,
        item.answerText,
        item.captureStatus,
        item.inputMode,
        item.wordCount,
        item.characterCount,
        item.lineCount,
        item.timeSpentSeconds,
        item.revisionCount,
        item.isSkipped,
        item.startedAt,
        item.submittedAt,
        item.lastUpdatedAt
      );
      paramIndex += 18;
    }

    const query = `
      INSERT INTO mock_interview_responses (
        session_id, user_id, question_index, question_id, question_title, topic,
        answer_text, capture_status, input_mode, word_count, character_count, line_count,
        time_spent_seconds, revision_count, is_skipped, started_at, submitted_at,
        last_updated_at, created_at, updated_at
      )
      VALUES ${valuePlaceholders.join(', ')}
      ON CONFLICT (session_id, question_index)
      DO UPDATE SET
        user_id = COALESCE(EXCLUDED.user_id, mock_interview_responses.user_id),
        question_id = EXCLUDED.question_id,
        question_title = EXCLUDED.question_title,
        topic = EXCLUDED.topic,
        answer_text = EXCLUDED.answer_text,
        capture_status = EXCLUDED.capture_status,
        input_mode = EXCLUDED.input_mode,
        word_count = EXCLUDED.word_count,
        character_count = EXCLUDED.character_count,
        line_count = EXCLUDED.line_count,
        time_spent_seconds = GREATEST(mock_interview_responses.time_spent_seconds, EXCLUDED.time_spent_seconds),
        revision_count = GREATEST(mock_interview_responses.revision_count, EXCLUDED.revision_count),
        is_skipped = EXCLUDED.is_skipped,
        started_at = COALESCE(mock_interview_responses.started_at, EXCLUDED.started_at),
        submitted_at = EXCLUDED.submitted_at,
        last_updated_at = EXCLUDED.last_updated_at,
        updated_at = NOW()
      RETURNING *;
    `;

    const result = await executor.query(query, params);
    if (result && Array.isArray(result.rows) && result.rows.length > 0) {
      const formatted = result.rows
        .map(formatResponseRow)
        .sort((a, b) => a.questionIndex - b.questionIndex);
      saveInMemorySessionResponses(session.id, formatted);
      return formatted;
    }
  } catch (err) {
    console.warn('Database query failed in upsertInterviewResponses, using in-memory store:', err.message);
  }

  return saveInMemorySessionResponses(session.id, inMemoryFormatted);
};

/**
 * Retrieves all persisted response rows for a mock interview session ordered by question index.
 */
const findResponsesBySessionId = async (sessionId, executor = db) => {
  const numericId = Number(sessionId);
  if (!Number.isInteger(numericId) || numericId <= 0) return [];

  try {
    const result = await executor.query(
      `SELECT * FROM mock_interview_responses WHERE session_id = $1 ORDER BY question_index ASC;`,
      [numericId]
    );
    if (result && Array.isArray(result.rows)) {
      return result.rows.map(formatResponseRow);
    }
  } catch (err) {
    console.warn('Database query failed in findResponsesBySessionId, reading in-memory store:', err.message);
  }

  return inMemorySessionResponses.get(String(numericId)) || [];
};

/**
 * Deletes all normalized response rows for a session (e.g. when regenerating session questions).
 */
const deleteResponsesBySessionId = async (sessionId, executor = db) => {
  const numericId = Number(sessionId);
  if (!Number.isInteger(numericId) || numericId <= 0) return;

  inMemorySessionResponses.delete(String(numericId));
  try {
    await executor.query(`DELETE FROM mock_interview_responses WHERE session_id = $1;`, [numericId]);
  } catch (err) {
    console.warn('Database query failed in deleteResponsesBySessionId:', err.message);
  }
};

module.exports = {
  formatResponseRow,
  upsertInterviewResponses,
  findResponsesBySessionId,
  deleteResponsesBySessionId,
};

process.env.JWT_SECRET = 'integration-test-secret-mock-interview-stt';

jest.mock('../../config/db', () => ({
  connect: jest.fn(),
  query: jest.fn(),
}));

jest.mock('../../services/cloudinaryService', () => ({
  isCloudinaryConfigured: jest.fn(() => false),
  uploadAudioBuffer: jest.fn(),
  deleteAudioFile: jest.fn(),
  uploadFile: jest.fn(),
  uploadBuffer: jest.fn(),
  deleteFile: jest.fn(),
  getAuthenticatedDownloadUrl: jest.fn(),
}));

jest.mock('../../services/geminiService', () => {
  const actual = jest.requireActual('../../services/geminiService');
  return {
    ...actual,
    transcribeAudioWithGemini: jest.fn(),
  };
});

const fs = require('fs');
const path = require('path');
const request = require('supertest');
const app = require('../../app');
const db = require('../../config/db');
const { signToken } = require('../../services/tokenService');
const { transcribeAudioWithGemini } = require('../../services/geminiService');
const { LOCAL_AUDIO_UPLOAD_DIR } = require('../../services/mockInterviewAudioService');

const VALID_WEBM_BUFFER = Buffer.concat([
  Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]),
  Buffer.from('mock-webm-opus-audio-frames-payload-0123456789'),
]);

const VALID_WAV_BUFFER = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from('WAVE'),
  Buffer.from('fmt mock-pcm-audio-data-payload-0123456789'),
]);

describe('Mock Interview STT & Transcript Processing Integration Tests', () => {
  let candidateToken;
  let otherCandidateToken;
  let sessionStore;
  let responseRowsStore;
  const createdLocalFiles = new Set();

  const sampleQuestions = [
    {
      id: 1,
      number: 1,
      title: 'Question 1',
      topic: 'System Design',
      category: 'Backend',
      difficulty: 'Medium',
      duration: '5 min',
      description: 'Design a rate limiter using Redis for a distributed API gateway.',
      question: 'Design a rate limiter using Redis for a distributed API gateway.',
    },
    {
      id: 2,
      number: 2,
      title: 'Question 2',
      topic: 'Databases',
      category: 'Backend',
      difficulty: 'Hard',
      duration: '8 min',
      description: 'How do you handle database connection pooling under high concurrency?',
      question: 'How do you handle database connection pooling under high concurrency?',
    },
  ];

  const makeSessionRow = (overrides = {}) => ({
    id: 951,
    session_code: '#INT-95101',
    user_id: 201,
    role_id: 'backend',
    role_title: 'Backend Developer',
    category: 'engineering',
    candidate_name: 'Maya Candidate',
    job_description: 'Senior Backend Developer with Node.js, Redis, and PostgreSQL.',
    jd_analysis: { technicalSkills: ['Redis', 'Node.js', 'PostgreSQL'] },
    interview_mode: 'voice',
    persona: 'balanced',
    focus_type: 'balanced',
    difficulty: 'mixed',
    status: 'in_progress',
    questions: sampleQuestions,
    responses: {},
    response_records: {},
    conversation_history: [],
    current_question_index: 0,
    follow_up_counts: {},
    question_evaluations: [],
    evaluation: null,
    overall_score: null,
    duration_seconds: 0,
    time_limit_seconds: 900,
    timer_state: {},
    started_at: '2026-12-20T07:00:00.000Z',
    completed_at: null,
    created_at: '2026-12-20T07:00:00.000Z',
    updated_at: '2026-12-20T07:00:00.000Z',
    ...overrides,
  });

  const installSqlMock = (initialSession = makeSessionRow()) => {
    sessionStore = initialSession ? { ...initialSession } : null;
    responseRowsStore = [];
    let responseSeq = 1;
    let auditSeq = 1;

    db.query.mockImplementation(async (sql, values = []) => {
      const normalized = String(sql || '').replace(/\s+/g, ' ').trim();

      if (normalized.includes('SELECT * FROM mock_interview_sessions')) {
        if (!sessionStore) return { rows: [] };
        const lookup = String(values[0] || '').toLowerCase();
        const matches =
          String(sessionStore.id) === lookup ||
          String(sessionStore.session_code || '').toLowerCase() === lookup;
        return { rows: matches ? [{ ...sessionStore }] : [] };
      }

      if (normalized.includes('UPDATE mock_interview_sessions')) {
        sessionStore = {
          ...sessionStore,
          responses: JSON.parse(values[0]),
          current_question_index: values[1],
          duration_seconds: values[2],
          interview_mode: values[3],
          persona: values[4],
          status: values[5],
          conversation_history: JSON.parse(values[6]),
          follow_up_counts: JSON.parse(values[7]),
          question_evaluations: JSON.parse(values[8]),
          response_records: JSON.parse(values[9]),
          time_limit_seconds: values[10],
          timer_state: JSON.parse(values[11]),
          updated_at: new Date().toISOString(),
        };
        return { rows: [{ ...sessionStore }] };
      }

      if (normalized.includes('INSERT INTO mock_interview_responses')) {
        const stride = 25;
        const upserted = [];
        for (let offset = 0; offset < values.length; offset += stride) {
          const rowObj = {
            id: responseSeq++,
            session_id: values[offset],
            user_id: values[offset + 1],
            question_index: values[offset + 2],
            question_id: values[offset + 3],
            question_title: values[offset + 4],
            topic: values[offset + 5],
            answer_text: values[offset + 6],
            capture_status: values[offset + 7],
            input_mode: values[offset + 8],
            word_count: values[offset + 9],
            character_count: values[offset + 10],
            line_count: values[offset + 11],
            time_spent_seconds: values[offset + 12],
            revision_count: values[offset + 13],
            is_skipped: values[offset + 14],
            audio_url: values[offset + 15],
            audio_public_id: values[offset + 16],
            audio_mime_type: values[offset + 17],
            audio_size_bytes: values[offset + 18],
            audio_duration_ms: values[offset + 19],
            audio_storage_provider: values[offset + 20],
            audio_uploaded_at: values[offset + 21],
            started_at: values[offset + 22],
            submitted_at: values[offset + 23],
            last_updated_at: values[offset + 24],
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };
          const existingIdx = responseRowsStore.findIndex(
            (r) =>
              Number(r.session_id) === Number(rowObj.session_id) &&
              Number(r.question_index) === Number(rowObj.question_index)
          );
          if (existingIdx >= 0) {
            responseRowsStore[existingIdx] = {
              ...responseRowsStore[existingIdx],
              ...rowObj,
              id: responseRowsStore[existingIdx].id,
            };
            upserted.push({ ...responseRowsStore[existingIdx] });
          } else {
            responseRowsStore.push(rowObj);
            upserted.push({ ...rowObj });
          }
        }
        return { rows: upserted };
      }

      if (normalized.includes('SELECT * FROM mock_interview_responses')) {
        return { rows: [...responseRowsStore] };
      }

      if (normalized.includes('INSERT INTO audit_logs')) {
        return {
          rows: [{ id: auditSeq++, event_id: `evt-${auditSeq}`, created_at: new Date().toISOString() }],
        };
      }

      return { rows: [] };
    });
  };

  beforeEach(() => {
    jest.clearAllMocks();
    candidateToken = signToken({
      id: 201,
      email: 'maya@example.com',
      fullName: 'Maya Candidate',
      role: 'candidate',
    });
    otherCandidateToken = signToken({
      id: 999,
      email: 'other@example.com',
      fullName: 'Other User',
      role: 'candidate',
    });
    installSqlMock();
  });

  afterEach(async () => {
    for (const fileName of createdLocalFiles) {
      const fullPath = path.join(LOCAL_AUDIO_UPLOAD_DIR, path.basename(fileName));
      try {
        await fs.promises.unlink(fullPath);
      } catch {
        // Ignore cleanup errors
      }
    }
    createdLocalFiles.clear();
  });

  test('POST /api/mock-interviews/speech-to-text transcribes audio and returns processed transcript analysis', async () => {
    transcribeAudioWithGemini.mockResolvedValue({
      transcript: 'Candidate: [00:04] um, we built a distributed rate limiter using Redis and token bucket.',
    });

    const res = await request(app)
      .post('/api/mock-interviews/speech-to-text')
      .set('Authorization', `Bearer ${candidateToken}`)
      .field('language', 'en')
      .field('durationMs', '5000')
      .field('removeFillers', 'true')
      .field('questionText', 'Design a rate limiter using Redis.')
      .attach('audio', VALID_WEBM_BUFFER, {
        filename: 'answer.webm',
        contentType: 'audio/webm',
      });

    expect(res.statusCode).toBe(200);
    expect(res.body.working).toBe(true);
    expect(res.body.transcript).toBe(
      'We built a distributed rate limiter using Redis and token bucket.'
    );
    expect(res.body.rawTranscript).toContain('um, we built');
    expect(res.body.provider).toBe('gemini-stt');
    expect(res.body.estimatedWpm).toBe(132);
    expect(res.body.transcriptAnalysis).toMatchObject({
      paceLabel: 'conversational',
      fillerCount: 1,
      sentenceCount: 1,
    });
    expect(res.body.transcriptAnalysis.matchedKeywords).toEqual(
      expect.arrayContaining(['redis', 'rate', 'limiter'])
    );
  });

  test('POST /api/mock-interviews/sessions/:id/responses/:questionIndex/transcribe saves transcript to session response', async () => {
    transcribeAudioWithGemini.mockResolvedValue({
      transcript: 'We partitioned Redis keys by tenant and applied sliding window counters.',
    });

    const res = await request(app)
      .post('/api/mock-interviews/sessions/951/responses/0/transcribe')
      .set('Authorization', `Bearer ${candidateToken}`)
      .field('saveToResponse', 'true')
      .field('captureAction', 'capture')
      .field('durationMs', '4000')
      .attach('audio', VALID_WAV_BUFFER, {
        filename: 'q0.wav',
        contentType: 'audio/wav',
      });

    expect(res.statusCode).toBe(200);
    expect(res.body.working).toBe(true);
    expect(res.body.transcript).toBe(
      'We partitioned Redis keys by tenant and applied sliding window counters.'
    );
    expect(res.body.capturedRecord).toMatchObject({
      questionIndex: 0,
      inputMode: 'voice',
      captureStatus: 'captured',
      answerText: 'We partitioned Redis keys by tenant and applied sliding window counters.',
    });
    expect(sessionStore.responses['0']).toBe(
      'We partitioned Redis keys by tenant and applied sliding window counters.'
    );
  });

  test('POST /api/mock-interviews/sessions/:id/responses/:questionIndex/transcribe falls back to stored audio on disk', async () => {
    // First upload audio to local storage
    const uploadRes = await request(app)
      .post('/api/mock-interviews/sessions/951/responses/1/audio')
      .set('Authorization', `Bearer ${candidateToken}`)
      .field('durationMs', '3500')
      .attach('audio', VALID_WEBM_BUFFER, {
        filename: 'q1-stored.webm',
        contentType: 'audio/webm',
      });

    expect(uploadRes.statusCode).toBe(201);
    createdLocalFiles.add(uploadRes.body.audio.publicId);

    transcribeAudioWithGemini.mockResolvedValue({
      transcript: 'We use PgBouncer in transaction pooling mode to cap database connections.',
    });

    const transcribeRes = await request(app)
      .post('/api/mock-interviews/sessions/951/responses/1/transcribe')
      .set('Authorization', `Bearer ${candidateToken}`)
      .field('saveToResponse', 'true');

    expect(transcribeRes.statusCode).toBe(200);
    expect(transcribeRes.body.transcript).toBe(
      'We use PgBouncer in transaction pooling mode to cap database connections.'
    );
    expect(transcribeRes.body.durationMs).toBe(3500);
    expect(transcribeAudioWithGemini).toHaveBeenCalledTimes(1);
  });

  test('POST /api/mock-interviews/sessions/:id/responses/:questionIndex/audio with transcribe=true auto-transcribes uploaded audio', async () => {
    transcribeAudioWithGemini.mockResolvedValue({
      transcript: 'Token bucket allows bursts while smoothing sustained traffic.',
    });

    const res = await request(app)
      .post('/api/mock-interviews/sessions/951/responses/0/audio')
      .set('Authorization', `Bearer ${candidateToken}`)
      .field('transcribe', 'true')
      .field('captureAction', 'capture')
      .field('durationMs', '3000')
      .attach('audio', VALID_WEBM_BUFFER, {
        filename: 'auto.webm',
        contentType: 'audio/webm',
      });

    expect(res.statusCode).toBe(201);
    createdLocalFiles.add(res.body.audio.publicId);
    expect(res.body.transcript).toBe(
      'Token bucket allows bursts while smoothing sustained traffic.'
    );
    expect(res.body.capturedRecord.answerText).toBe(
      'Token bucket allows bursts while smoothing sustained traffic.'
    );
  });

  test('POST /api/mock-interviews/transcripts/process and session process-transcript clean and persist transcripts', async () => {
    // Standalone processing
    const standaloneRes = await request(app)
      .post('/api/mock-interviews/transcripts/process')
      .set('Authorization', `Bearer ${candidateToken}`)
      .send({
        transcript: 'Candidate: um, we scaled Node.js workers behind an nginx load balancer.',
        durationMs: 4500,
        removeFillers: true,
        questionText: 'How do you scale Node.js APIs?',
      });

    expect(standaloneRes.statusCode).toBe(200);
    expect(standaloneRes.body.working).toBe(true);
    expect(standaloneRes.body.transcript).toBe(
      'We scaled Node.js workers behind an nginx load balancer.'
    );
    expect(standaloneRes.body.transcriptAnalysis.fillerCount).toBe(1);

    // Session-scoped processing reading existing answer and saving back
    sessionStore.responses = { 0: 'Um, we use Redis cluster for distributed rate limiting.' };
    sessionStore.response_records = {
      0: {
        questionIndex: 0,
        answerText: 'Um, we use Redis cluster for distributed rate limiting.',
        captureStatus: 'draft',
        inputMode: 'voice',
        audio: { durationMs: 4000 },
      },
    };

    const sessionRes = await request(app)
      .post('/api/mock-interviews/sessions/951/responses/0/process-transcript')
      .set('Authorization', `Bearer ${candidateToken}`)
      .send({
        removeFillers: true,
        saveToResponse: true,
      });

    expect(sessionRes.statusCode).toBe(200);
    expect(sessionRes.body.transcript).toBe('We use Redis cluster for distributed rate limiting.');
    expect(sessionRes.body.capturedRecord.answerText).toBe(
      'We use Redis cluster for distributed rate limiting.'
    );
  });

  test('enforces ownership, validation, and session status checks on STT & transcript endpoints', async () => {
    const forbiddenRes = await request(app)
      .post('/api/mock-interviews/sessions/951/responses/0/transcribe')
      .set('Authorization', `Bearer ${otherCandidateToken}`)
      .attach('audio', VALID_WEBM_BUFFER, {
        filename: 'unauth.webm',
        contentType: 'audio/webm',
      });
    expect(forbiddenRes.statusCode).toBe(403);

    const missingFileRes = await request(app)
      .post('/api/mock-interviews/speech-to-text')
      .set('Authorization', `Bearer ${candidateToken}`);
    expect(missingFileRes.statusCode).toBe(400);

    const invalidIndexRes = await request(app)
      .post('/api/mock-interviews/sessions/951/responses/99/transcribe')
      .set('Authorization', `Bearer ${candidateToken}`)
      .attach('audio', VALID_WEBM_BUFFER, {
        filename: 'bad-idx.webm',
        contentType: 'audio/webm',
      });
    expect(invalidIndexRes.statusCode).toBe(400);

    sessionStore.status = 'completed';
    const completedRes = await request(app)
      .post('/api/mock-interviews/sessions/951/responses/0/transcribe')
      .set('Authorization', `Bearer ${candidateToken}`)
      .attach('audio', VALID_WEBM_BUFFER, {
        filename: 'completed.webm',
        contentType: 'audio/webm',
      });
    expect(completedRes.statusCode).toBe(400);
  });
});

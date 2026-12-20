process.env.JWT_SECRET = 'integration-test-secret-mock-interview-audio';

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

const fs = require('fs');
const path = require('path');
const request = require('supertest');
const app = require('../../app');
const db = require('../../config/db');
const cloudinaryService = require('../../services/cloudinaryService');
const { signToken } = require('../../services/tokenService');
const { LOCAL_AUDIO_UPLOAD_DIR } = require('../../services/mockInterviewAudioService');

// Valid minimal container headers + payload bytes for signature validation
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

describe('Mock Interview Audio Upload API Integration Tests', () => {
  let candidateToken;
  let otherCandidateToken;
  let adminToken;
  let sessionStore;
  let responseRowsStore;
  let auditLogsStore;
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
      description: 'Design a rate limiter for a distributed API gateway.',
      question: 'Design a rate limiter for a distributed API gateway.',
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
    id: 901,
    session_code: '#INT-90101',
    user_id: 201,
    role_id: 'backend',
    role_title: 'Backend Developer',
    category: 'engineering',
    candidate_name: 'Maya Candidate',
    job_description: 'Senior Backend Developer with Node.js and PostgreSQL.',
    jd_analysis: null,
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
    auditLogsStore = [];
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
        const sid = Number(values[0]);
        return {
          rows: responseRowsStore
            .filter((r) => Number(r.session_id) === sid)
            .sort((a, b) => a.question_index - b.question_index)
            .map((r) => ({ ...r })),
        };
      }

      if (normalized.includes('INSERT INTO audit_logs')) {
        const auditRow = {
          id: auditSeq++,
          event_id: values[0],
          event_type: values[1],
          action_type: values[2],
          module: values[3],
          severity: values[4],
          status: values[5],
          actor_user_id: values[6],
          actor_name: values[7],
          actor_email: values[8],
          actor_role: values[9],
          target_type: values[10],
          target_id: values[11],
          target_label: values[12],
          ip_address: values[13],
          user_agent: values[14],
          request_method: values[15],
          request_path: values[16],
          correlation_id: values[17],
          description: values[18],
          changes: JSON.parse(values[19] || '{}'),
          metadata: JSON.parse(values[20] || '{}'),
          occurred_at: new Date().toISOString(),
          created_at: new Date().toISOString(),
        };
        auditLogsStore.push(auditRow);
        return { rows: [auditRow] };
      }

      return { rows: [] };
    });
  };

  beforeAll(() => {
    candidateToken = signToken({
      id: 201,
      email: 'maya.candidate@example.com',
      fullName: 'Maya Candidate',
      role: 'candidate',
    });
    otherCandidateToken = signToken({
      id: 999,
      email: 'other.candidate@example.com',
      fullName: 'Other Candidate',
      role: 'candidate',
    });
    adminToken = signToken({
      id: 1,
      email: 'admin@intellihire.com',
      fullName: 'System Admin',
      role: 'admin',
    });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    cloudinaryService.isCloudinaryConfigured.mockReturnValue(false);
    installSqlMock();
  });

  afterEach(async () => {
    for (const filePath of createdLocalFiles) {
      try {
        if (fs.existsSync(filePath)) {
          await fs.promises.unlink(filePath);
        }
      } catch {
        // Ignore cleanup errors
      }
    }
    createdLocalFiles.clear();
  });

  describe('Local storage upload, streaming, replacement, and deletion lifecycle', () => {
    test('uploads WebM audio, persists DB + response records + audit event, streams full & Range bytes, and deletes cleanly', async () => {
      const uploadRes = await request(app)
        .post('/api/mock-interviews/sessions/901/responses/0/audio')
        .set('Authorization', `Bearer ${candidateToken}`)
        .field('durationMs', '14250')
        .field('transcriptText', 'We can use a token bucket backed by Redis Lua scripts.')
        .field('timeSpentSeconds', '35')
        .attach('audio', VALID_WEBM_BUFFER, {
          filename: 'answer-q0.webm',
          contentType: 'audio/webm',
        });

      expect(uploadRes.status).toBe(201);
      expect(uploadRes.body.working).toBe(true);
      expect(uploadRes.body.audio).toMatchObject({
        url: '/api/mock-interviews/sessions/901/responses/0/audio',
        mimeType: 'audio/webm',
        sizeBytes: VALID_WEBM_BUFFER.length,
        durationMs: 14250,
        storageProvider: 'local',
      });
      expect(uploadRes.body.capturedRecord.answerText).toBe(
        'We can use a token bucket backed by Redis Lua scripts.'
      );
      expect(uploadRes.body.capturedRecord.audio.publicId).toBeTruthy();

      const storedFileName = uploadRes.body.audio.publicId;
      const storedFilePath = path.join(LOCAL_AUDIO_UPLOAD_DIR, storedFileName);
      createdLocalFiles.add(storedFilePath);
      expect(fs.existsSync(storedFilePath)).toBe(true);

      // Verify normalized mock_interview_responses row has audio columns persisted
      expect(responseRowsStore).toHaveLength(2);
      const q0Row = responseRowsStore.find((r) => Number(r.question_index) === 0);
      expect(q0Row).toMatchObject({
        session_id: 901,
        question_index: 0,
        input_mode: 'voice',
        audio_public_id: storedFileName,
        audio_mime_type: 'audio/webm',
        audio_size_bytes: VALID_WEBM_BUFFER.length,
        audio_duration_ms: 14250,
        audio_storage_provider: 'local',
      });

      // Verify audit log was emitted
      expect(auditLogsStore).toHaveLength(1);
      expect(auditLogsStore[0].event_type).toBe('MOCK_INTERVIEW_AUDIO_UPLOADED');
      expect(auditLogsStore[0].status).toBe('success');

      // Full GET stream
      const streamRes = await request(app)
        .get('/api/mock-interviews/sessions/901/responses/0/audio')
        .set('Authorization', `Bearer ${candidateToken}`)
        .buffer(true)
        .parse((res, callback) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => callback(null, Buffer.concat(chunks)));
        });

      expect(streamRes.status).toBe(200);
      expect(streamRes.headers['content-type']).toContain('audio/webm');
      expect(streamRes.headers['accept-ranges']).toBe('bytes');
      expect(Buffer.compare(streamRes.body, VALID_WEBM_BUFFER)).toBe(0);

      // Partial Range GET stream
      const rangeRes = await request(app)
        .get('/api/mock-interviews/sessions/901/responses/0/audio')
        .set('Authorization', `Bearer ${candidateToken}`)
        .set('Range', 'bytes=0-7')
        .buffer(true)
        .parse((res, callback) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => callback(null, Buffer.concat(chunks)));
        });

      expect(rangeRes.status).toBe(206);
      expect(rangeRes.headers['content-range']).toBe(`bytes 0-7/${VALID_WEBM_BUFFER.length}`);
      expect(Buffer.compare(rangeRes.body, VALID_WEBM_BUFFER.subarray(0, 8))).toBe(0);

      // Replace audio on same question via /sessions/:id/audio endpoint -> old file removed
      const replaceRes = await request(app)
        .post('/api/mock-interviews/sessions/901/audio')
        .set('Authorization', `Bearer ${candidateToken}`)
        .field('questionIndex', '0')
        .field('durationMs', '9500')
        .attach('audio', VALID_WAV_BUFFER, {
          filename: 're-recorded.wav',
          contentType: 'audio/wav',
        });

      expect(replaceRes.status).toBe(201);
      expect(replaceRes.body.audio.mimeType).toBe('audio/wav');

      const replacedFilePath = path.join(LOCAL_AUDIO_UPLOAD_DIR, replaceRes.body.audio.publicId);
      createdLocalFiles.add(replacedFilePath);
      expect(fs.existsSync(replacedFilePath)).toBe(true);
      expect(fs.existsSync(storedFilePath)).toBe(false);

      // Delete audio -> file removed from disk, metadata cleared, audit logged
      const deleteRes = await request(app)
        .delete('/api/mock-interviews/sessions/901/responses/0/audio')
        .set('Authorization', `Bearer ${candidateToken}`);

      expect(deleteRes.status).toBe(200);
      expect(deleteRes.body.working).toBe(true);
      expect(deleteRes.body.updatedRecord.audio).toBeUndefined();
      expect(fs.existsSync(replacedFilePath)).toBe(false);

      const getAfterDelete = await request(app)
        .get('/api/mock-interviews/sessions/901/responses/0/audio')
        .set('Authorization', `Bearer ${candidateToken}`);
      expect(getAfterDelete.status).toBe(404);

      expect(auditLogsStore.some((a) => a.event_type === 'MOCK_INTERVIEW_AUDIO_DELETED')).toBe(true);
    });
  });

  describe('Cloudinary storage integration path', () => {
    test('uploads to Cloudinary when configured, redirects on GET, and deletes via Cloudinary on DELETE', async () => {
      cloudinaryService.isCloudinaryConfigured.mockReturnValue(true);
      cloudinaryService.uploadAudioBuffer.mockResolvedValueOnce({
        secure_url: 'https://res.cloudinary.com/demo/video/upload/v1/intellihire/mock-interview-audio/sample.webm',
        public_id: 'intellihire/mock-interview-audio/session-901-q1-abc',
      });
      cloudinaryService.deleteAudioFile.mockResolvedValueOnce({ result: 'ok' });

      const uploadRes = await request(app)
        .post('/api/mock-interviews/sessions/901/responses/1/audio')
        .set('Authorization', `Bearer ${candidateToken}`)
        .field('durationMs', '21000')
        .attach('audio', VALID_WEBM_BUFFER, {
          filename: 'q1-cloud.webm',
          contentType: 'audio/webm',
        });

      expect(uploadRes.status).toBe(201);
      expect(cloudinaryService.uploadAudioBuffer).toHaveBeenCalledTimes(1);
      expect(uploadRes.body.audio).toMatchObject({
        url: 'https://res.cloudinary.com/demo/video/upload/v1/intellihire/mock-interview-audio/sample.webm',
        publicId: 'intellihire/mock-interview-audio/session-901-q1-abc',
        storageProvider: 'cloudinary',
      });

      const getRes = await request(app)
        .get('/api/mock-interviews/sessions/901/responses/1/audio')
        .set('Authorization', `Bearer ${candidateToken}`);

      expect(getRes.status).toBe(302);
      expect(getRes.headers.location).toBe(
        'https://res.cloudinary.com/demo/video/upload/v1/intellihire/mock-interview-audio/sample.webm'
      );

      const deleteRes = await request(app)
        .delete('/api/mock-interviews/sessions/901/responses/1/audio')
        .set('Authorization', `Bearer ${candidateToken}`);

      expect(deleteRes.status).toBe(200);
      expect(cloudinaryService.deleteAudioFile).toHaveBeenCalledWith(
        'intellihire/mock-interview-audio/session-901-q1-abc'
      );
    });
  });

  describe('Authorization and validation guards', () => {
    test('rejects unauthenticated and non-owner access with 401/403 while allowing admin', async () => {
      const unauthRes = await request(app)
        .post('/api/mock-interviews/sessions/901/responses/0/audio')
        .attach('audio', VALID_WEBM_BUFFER, {
          filename: 'unauth.webm',
          contentType: 'audio/webm',
        });
      expect(unauthRes.status).toBe(401);

      const forbiddenRes = await request(app)
        .post('/api/mock-interviews/sessions/901/responses/0/audio')
        .set('Authorization', `Bearer ${otherCandidateToken}`)
        .attach('audio', VALID_WEBM_BUFFER, {
          filename: 'forbidden.webm',
          contentType: 'audio/webm',
        });
      expect(forbiddenRes.status).toBe(403);

      const adminRes = await request(app)
        .post('/api/mock-interviews/sessions/901/responses/0/audio')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('audio', VALID_WEBM_BUFFER, {
          filename: 'admin-test.webm',
          contentType: 'audio/webm',
        });
      expect(adminRes.status).toBe(201);
      createdLocalFiles.add(
        path.join(LOCAL_AUDIO_UPLOAD_DIR, adminRes.body.audio.publicId)
      );
    });

    test('rejects unsupported MIME types, invalid audio signatures, missing files, invalid questionIndex, and completed sessions', async () => {
      const badMimeRes = await request(app)
        .post('/api/mock-interviews/sessions/901/responses/0/audio')
        .set('Authorization', `Bearer ${candidateToken}`)
        .attach('audio', Buffer.from('%PDF-1.4 fake pdf'), {
          filename: 'resume.pdf',
          contentType: 'application/pdf',
        });
      expect(badMimeRes.status).toBe(400);

      const badSigRes = await request(app)
        .post('/api/mock-interviews/sessions/901/responses/0/audio')
        .set('Authorization', `Bearer ${candidateToken}`)
        .attach('audio', Buffer.from('not-actually-webm-binary-content-123456'), {
          filename: 'corrupted.webm',
          contentType: 'audio/webm',
        });
      expect(badSigRes.status).toBe(400);

      const missingFileRes = await request(app)
        .post('/api/mock-interviews/sessions/901/audio')
        .set('Authorization', `Bearer ${candidateToken}`)
        .field('questionIndex', '0');
      expect(missingFileRes.status).toBe(400);

      const outOfBoundsRes = await request(app)
        .post('/api/mock-interviews/sessions/901/responses/99/audio')
        .set('Authorization', `Bearer ${candidateToken}`)
        .attach('audio', VALID_WEBM_BUFFER, {
          filename: 'oob.webm',
          contentType: 'audio/webm',
        });
      expect(outOfBoundsRes.status).toBe(400);

      installSqlMock(makeSessionRow({ status: 'completed' }));
      const completedSessionRes = await request(app)
        .post('/api/mock-interviews/sessions/901/responses/0/audio')
        .set('Authorization', `Bearer ${candidateToken}`)
        .attach('audio', VALID_WEBM_BUFFER, {
          filename: 'completed.webm',
          contentType: 'audio/webm',
        });
      expect(completedSessionRes.status).toBe(400);
    });
  });
});

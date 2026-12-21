const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const cloudinaryService = require('./cloudinaryService');

const LOCAL_AUDIO_UPLOAD_DIR = path.join(__dirname, '../../uploads/mock-interview-audio');

const MIME_TO_EXTENSION = Object.freeze({
  'audio/webm': '.webm',
  'video/webm': '.webm',
  'audio/ogg': '.ogg',
  'application/ogg': '.ogg',
  'audio/opus': '.opus',
  'audio/mp4': '.mp4',
  'audio/m4a': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/wave': '.wav',
  'audio/aac': '.aac',
});

const normalizeBaseMimeType = (mimeType = '') =>
  String(mimeType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();

const resolveAudioExtension = (originalFilename = '', mimeType = '') => {
  const ext = path.extname(String(originalFilename || '')).toLowerCase();
  if (ext && ['.webm', '.ogg', '.opus', '.mp4', '.m4a', '.mp3', '.wav', '.aac'].includes(ext)) {
    return ext;
  }
  const baseMime = normalizeBaseMimeType(mimeType);
  return MIME_TO_EXTENSION[baseMime] || '.webm';
};

/**
 * Validates that an uploaded audio buffer is non-empty and matches known audio container signatures
 * when recognizable headers are present.
 * @param {Buffer} buffer
 * @param {string} [mimeType='']
 * @returns {boolean}
 */
const hasValidAudioBuffer = (buffer, mimeType = '') => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) {
    return false;
  }

  const baseMime = normalizeBaseMimeType(mimeType);

  // WebM / Matroska (EBML header: 1A 45 DF A3)
  if (baseMime === 'audio/webm' || baseMime === 'video/webm') {
    return (
      buffer[0] === 0x1a &&
      buffer[1] === 0x45 &&
      buffer[2] === 0xdf &&
      buffer[3] === 0xa3
    );
  }

  // Ogg / Opus ("OggS")
  if (baseMime === 'audio/ogg' || baseMime === 'application/ogg' || baseMime === 'audio/opus') {
    return buffer.subarray(0, 4).toString('ascii') === 'OggS';
  }

  // WAV ("RIFF....WAVE")
  if (baseMime === 'audio/wav' || baseMime === 'audio/x-wav' || baseMime === 'audio/wave') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WAVE'
    );
  }

  // MP4 / M4A ("ftyp" box at offset 4)
  if (baseMime === 'audio/mp4' || baseMime === 'audio/m4a' || baseMime === 'audio/x-m4a') {
    return buffer.subarray(4, 8).toString('ascii') === 'ftyp';
  }

  // MP3 ("ID3" tag or MPEG sync frame)
  if (baseMime === 'audio/mpeg' || baseMime === 'audio/mp3') {
    const isId3 = buffer.subarray(0, 3).toString('ascii') === 'ID3';
    const isSync = buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0;
    return isId3 || isSync;
  }

  return true;
};

const ensureLocalAudioDir = async () => {
  await fs.promises.mkdir(LOCAL_AUDIO_UPLOAD_DIR, { recursive: true });
};

/**
 * Resolves a local audio filename safely within the mock-interview-audio upload directory.
 * @param {string} filename
 * @returns {string|null}
 */
const resolveLocalAudioFilePath = (filename) => {
  if (!filename || typeof filename !== 'string') return null;
  const safeName = path.basename(filename);
  if (!safeName || safeName !== filename || safeName.includes('..')) {
    return null;
  }
  const fullPath = path.resolve(LOCAL_AUDIO_UPLOAD_DIR, safeName);
  const rootDir = path.resolve(LOCAL_AUDIO_UPLOAD_DIR);
  if (!fullPath.startsWith(rootDir + path.sep)) {
    return null;
  }
  return fullPath;
};

/**
 * Stores a mock interview audio recording in Cloudinary when configured,
 * falling back to local disk storage served through the session audio endpoint.
 *
 * @param {object} params
 * @param {object} params.file - Multer file object ({ buffer, originalname, mimetype, size })
 * @param {number|string} params.sessionId
 * @param {number} params.questionIndex
 * @param {number|null} [params.durationMs]
 * @returns {Promise<object>}
 */
const storeInterviewAudio = async ({
  file,
  sessionId,
  questionIndex,
  durationMs = null,
}) => {
  const mimeType = file.mimetype || 'audio/webm';
  const ext = resolveAudioExtension(file.originalname, mimeType);
  const uniqueId = `session-${sessionId}-q${questionIndex}-${randomUUID()}`;
  const fileName = `${uniqueId}${ext}`;
  const sizeBytes = Number(file.size) || file.buffer.length;
  const parsedDurationMs =
    durationMs !== undefined && durationMs !== null && Number.isFinite(Number(durationMs))
      ? Math.max(0, Math.round(Number(durationMs)))
      : null;
  const uploadedAt = new Date().toISOString();

  if (cloudinaryService.isCloudinaryConfigured()) {
    try {
      const uploadResult = await cloudinaryService.uploadAudioBuffer(file.buffer, fileName, {
        public_id: uniqueId,
      });
      return {
        url: uploadResult.secure_url || uploadResult.url,
        publicId: uploadResult.public_id,
        mimeType: normalizeBaseMimeType(mimeType) || 'audio/webm',
        sizeBytes,
        durationMs: parsedDurationMs,
        storageProvider: 'cloudinary',
        uploadedAt,
      };
    } catch (err) {
      console.warn(
        'Cloudinary audio upload failed, falling back to local storage:',
        err.message
      );
    }
  }

  await ensureLocalAudioDir();
  const targetPath = resolveLocalAudioFilePath(fileName);
  if (!targetPath) {
    const error = new Error('Could not resolve safe audio storage path.');
    error.statusCode = 500;
    throw error;
  }
  await fs.promises.writeFile(targetPath, file.buffer);

  return {
    url: `/api/mock-interviews/sessions/${encodeURIComponent(sessionId)}/responses/${encodeURIComponent(questionIndex)}/audio`,
    publicId: fileName,
    mimeType: normalizeBaseMimeType(mimeType) || 'audio/webm',
    sizeBytes,
    durationMs: parsedDurationMs,
    storageProvider: 'local',
    uploadedAt,
  };
};

/**
 * Deletes a previously stored interview audio asset from Cloudinary or local disk.
 * Failures are logged and swallowed so replacement/cleanup never breaks primary requests.
 * @param {object|null|undefined} audioMeta
 */
const deleteInterviewAudio = async (audioMeta) => {
  if (!audioMeta || !audioMeta.publicId) return;

  if (audioMeta.storageProvider === 'cloudinary') {
    try {
      await cloudinaryService.deleteAudioFile(audioMeta.publicId);
    } catch (err) {
      console.warn('Failed to delete Cloudinary interview audio:', err.message);
    }
    return;
  }

  if (audioMeta.storageProvider === 'local') {
    const localPath = resolveLocalAudioFilePath(audioMeta.publicId);
    if (localPath) {
      try {
        await fs.promises.unlink(localPath);
      } catch (err) {
        if (err.code !== 'ENOENT') {
          console.warn('Failed to delete local interview audio:', err.message);
        }
      }
    }
  }
};

module.exports = {
  LOCAL_AUDIO_UPLOAD_DIR,
  normalizeBaseMimeType,
  resolveAudioExtension,
  hasValidAudioBuffer,
  resolveLocalAudioFilePath,
  storeInterviewAudio,
  deleteInterviewAudio,
};

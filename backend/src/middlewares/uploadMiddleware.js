const multer = require("multer");

// Use in-memory buffer storage so files can be directly streamed to Cloudinary
const storage = multer.memoryStorage();

// Allowed file extensions and MIME types for CV documents (PDF only)
const ALLOWED_MIME_TYPES = [
  "application/pdf",
  "application/x-pdf",
  "application/octet-stream", // Fallback for some browsers on PDF
];

const fileFilter = (req, file, cb) => {
  const ext = file.originalname.substring(file.originalname.lastIndexOf(".")).toLowerCase();
  const validExtensions = [".pdf"];

  if (validExtensions.includes(ext) && (ALLOWED_MIME_TYPES.includes(file.mimetype) || file.mimetype === "application/pdf")) {
    cb(null, true);
  } else {
    cb(new Error("Invalid file format. Only PDF files are allowed."), false);
  }
};

const upload = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 Megabytes
  },
  fileFilter,
});

// Single CV file upload handler with friendly error handling
const uploadCv = (req, res, next) => {
  const handler = upload.single("cv");

  handler(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        return res.status(400).json({
          status: "error",
          message: "Uploaded CV file exceeds the 5MB size limit.",
        });
      }
      return res.status(400).json({
        status: "error",
        message: err.message,
      });
    } else if (err) {
      return res.status(400).json({
        status: "error",
        message: err.message || "File upload error.",
      });
    }
    next();
  });
};

// Allowed audio MIME types and extensions for Mock Interview voice recordings
const ALLOWED_AUDIO_MIME_TYPES = new Set([
  "audio/webm",
  "video/webm",
  "audio/ogg",
  "application/ogg",
  "audio/opus",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/aac",
]);

const ALLOWED_AUDIO_EXTENSIONS = new Set([
  ".webm",
  ".ogg",
  ".opus",
  ".mp4",
  ".m4a",
  ".mp3",
  ".wav",
  ".aac",
]);

const MAX_INTERVIEW_AUDIO_BYTES = 25 * 1024 * 1024; // 25 MB

const normalizeMimeType = (mime = "") =>
  String(mime || "")
    .split(";")[0]
    .trim()
    .toLowerCase();

const audioFileFilter = (req, file, cb) => {
  const originalName = String(file?.originalname || "");
  const dotIdx = originalName.lastIndexOf(".");
  const ext = dotIdx > -1 ? originalName.substring(dotIdx).toLowerCase() : "";
  const baseMime = normalizeMimeType(file?.mimetype);

  const mimeValid = ALLOWED_AUDIO_MIME_TYPES.has(baseMime);
  const extValid = !ext || ALLOWED_AUDIO_EXTENSIONS.has(ext);

  if ((mimeValid || (baseMime === "application/octet-stream" && ext && ALLOWED_AUDIO_EXTENSIONS.has(ext))) && extValid) {
    cb(null, true);
  } else {
    cb(
      new Error(
        "Unsupported audio file format. Allowed formats: WEBM, OGG, MP4/M4A, MP3, WAV, AAC."
      ),
      false
    );
  }
};

const audioUpload = multer({
  storage,
  limits: {
    fileSize: MAX_INTERVIEW_AUDIO_BYTES,
  },
  fileFilter: audioFileFilter,
});

// Single Mock Interview audio recording upload handler
const uploadInterviewAudio = (req, res, next) => {
  const handler = audioUpload.single("audio");

  handler(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        return res.status(400).json({
          status: "error",
          message: "Uploaded audio file exceeds the 25MB size limit.",
        });
      }
      return res.status(400).json({
        status: "error",
        message: err.message,
      });
    }
    if (err) {
      return res.status(400).json({
        status: "error",
        message: err.message || "Audio upload error.",
      });
    }
    return next();
  });
};

module.exports = {
  uploadCv,
  uploadInterviewAudio,
  MAX_INTERVIEW_AUDIO_BYTES,
  ALLOWED_AUDIO_MIME_TYPES,
  ALLOWED_AUDIO_EXTENSIONS,
};

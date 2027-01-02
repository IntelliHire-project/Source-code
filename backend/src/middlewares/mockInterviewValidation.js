const { errorResponse } = require('../utils/response');

const ALLOWED_CATEGORIES = ['engineering', 'design', 'data', 'qa'];

/**
 * Validates the payload for creating a new job role.
 */
const validateCreateRole = (req, res, next) => {
  const { title, category, description, skills, icon } = req.body || {};

  // 1. Role Title Validation
  if (!title || typeof title !== 'string' || !title.trim()) {
    return errorResponse(res, 'Role title is required and must be a non-empty string.', 400);
  }

  const trimmedTitle = title.trim();
  if (trimmedTitle.length < 2) {
    return errorResponse(res, 'Role title must be at least 2 characters long.', 400);
  }
  if (trimmedTitle.length > 100) {
    return errorResponse(res, 'Role title must not exceed 100 characters.', 400);
  }
  if (!/[a-zA-Z]/.test(trimmedTitle)) {
    return errorResponse(res, 'Role title must contain at least one alphabetic character.', 400);
  }

  // 2. Category Validation
  if (category !== undefined) {
    if (typeof category !== 'string' || !category.trim()) {
      return errorResponse(res, 'Category must be a non-empty string.', 400);
    }
    const normalizedCategory = category.trim().toLowerCase();
    if (normalizedCategory === 'all') {
      return errorResponse(
        res,
        "Category cannot be 'all'. Allowed categories are: " + ALLOWED_CATEGORIES.join(', '),
        400
      );
    }
    if (!ALLOWED_CATEGORIES.includes(normalizedCategory)) {
      return errorResponse(
        res,
        `Invalid category '${category}'. Allowed categories are: ${ALLOWED_CATEGORIES.join(', ')}`,
        400
      );
    }
    req.body.category = normalizedCategory;
  }

  // 3. Description Validation
  if (description !== undefined && description !== null) {
    if (typeof description !== 'string') {
      return errorResponse(res, 'Description must be a string.', 400);
    }
    if (description.trim().length > 1000) {
      return errorResponse(res, 'Description cannot exceed 1000 characters.', 400);
    }
  }

  // 4. Skills Validation
  if (skills !== undefined && skills !== null) {
    let parsedSkills = skills;
    if (typeof parsedSkills === 'string') {
      parsedSkills = parsedSkills.split(',').map((s) => s.trim()).filter(Boolean);
    }
    if (!Array.isArray(parsedSkills)) {
      return errorResponse(res, 'Skills must be an array of strings or a comma-separated string.', 400);
    }
    if (parsedSkills.length > 30) {
      return errorResponse(res, 'Cannot specify more than 30 skills for a single job role.', 400);
    }
    for (const skill of parsedSkills) {
      if (typeof skill !== 'string') {
        return errorResponse(res, 'Each skill must be a string.', 400);
      }
      if (skill.trim().length > 50) {
        return errorResponse(res, `Skill '${skill.slice(0, 25)}...' exceeds maximum length of 50 characters.`, 400);
      }
    }
    req.body.skills = parsedSkills.map((s) => s.trim()).filter(Boolean);
  }

  // 5. Icon Validation
  if (icon !== undefined && icon !== null) {
    if (typeof icon !== 'string' || !icon.trim()) {
      return errorResponse(res, 'Icon must be a valid string identifier.', 400);
    }
    if (icon.trim().length > 50) {
      return errorResponse(res, 'Icon identifier cannot exceed 50 characters.', 400);
    }
    req.body.icon = icon.trim();
  }

  req.body.title = trimmedTitle;
  return next();
};

/**
 * Validates the payload for updating an existing job role.
 */
const validateUpdateRole = (req, res, next) => {
  const { title, category, description, skills, icon } = req.body || {};

  if (!title && !category && description === undefined && skills === undefined && icon === undefined) {
    return errorResponse(res, 'At least one field to update must be provided.', 400);
  }

  // Validate title if present
  if (title !== undefined) {
    if (typeof title !== 'string' || !title.trim()) {
      return errorResponse(res, 'Role title cannot be empty.', 400);
    }
    const trimmedTitle = title.trim();
    if (trimmedTitle.length < 2) {
      return errorResponse(res, 'Role title must be at least 2 characters long.', 400);
    }
    if (trimmedTitle.length > 100) {
      return errorResponse(res, 'Role title must not exceed 100 characters.', 400);
    }
    if (!/[a-zA-Z]/.test(trimmedTitle)) {
      return errorResponse(res, 'Role title must contain at least one alphabetic character.', 400);
    }
    req.body.title = trimmedTitle;
  }

  // Validate category if present
  if (category !== undefined) {
    if (typeof category !== 'string' || !category.trim()) {
      return errorResponse(res, 'Category must be a non-empty string.', 400);
    }
    const normalizedCategory = category.trim().toLowerCase();
    if (normalizedCategory === 'all') {
      return errorResponse(
        res,
        "Category cannot be 'all'. Allowed categories are: " + ALLOWED_CATEGORIES.join(', '),
        400
      );
    }
    if (!ALLOWED_CATEGORIES.includes(normalizedCategory)) {
      return errorResponse(
        res,
        `Invalid category '${category}'. Allowed categories are: ${ALLOWED_CATEGORIES.join(', ')}`,
        400
      );
    }
    req.body.category = normalizedCategory;
  }

  // Validate description if present
  if (description !== undefined && description !== null) {
    if (typeof description !== 'string') {
      return errorResponse(res, 'Description must be a string.', 400);
    }
    if (description.trim().length > 1000) {
      return errorResponse(res, 'Description cannot exceed 1000 characters.', 400);
    }
    req.body.description = description.trim();
  }

  // Validate skills if present
  if (skills !== undefined && skills !== null) {
    let parsedSkills = skills;
    if (typeof parsedSkills === 'string') {
      parsedSkills = parsedSkills.split(',').map((s) => s.trim()).filter(Boolean);
    }
    if (!Array.isArray(parsedSkills)) {
      return errorResponse(res, 'Skills must be an array of strings or a comma-separated string.', 400);
    }
    if (parsedSkills.length > 30) {
      return errorResponse(res, 'Cannot specify more than 30 skills for a single job role.', 400);
    }
    for (const skill of parsedSkills) {
      if (typeof skill !== 'string') {
        return errorResponse(res, 'Each skill must be a string.', 400);
      }
      if (skill.trim().length > 50) {
        return errorResponse(res, `Skill '${skill.slice(0, 25)}...' exceeds maximum length of 50 characters.`, 400);
      }
    }
    req.body.skills = parsedSkills.map((s) => s.trim()).filter(Boolean);
  }

  // Validate icon if present
  if (icon !== undefined && icon !== null) {
    if (typeof icon !== 'string' || !icon.trim()) {
      return errorResponse(res, 'Icon must be a valid string identifier.', 400);
    }
    if (icon.trim().length > 50) {
      return errorResponse(res, 'Icon identifier cannot exceed 50 characters.', 400);
    }
    req.body.icon = icon.trim();
  }

  return next();
};

/**
 * Validates role-based access for mock interview operations.
 * Allows 'candidate', 'recruiter', and 'admin'. Rejects other unauthorized roles.
 */
const validateUserRoleAccess = (req, res, next) => {
  if (req.user && req.user.role) {
    const allowedRoles = ['candidate', 'recruiter', 'admin'];
    if (!allowedRoles.includes(req.user.role)) {
      return errorResponse(
        res,
        'Access denied. Your user role does not have permission to manage mock interview roles.',
        403
      );
    }
  }
  return next();
};

/**
 * Validates the payload for creating a job description for mock interviews.
 */
const validateCreateJobDescription = (req, res, next) => {
  const { jobDescription, description, content, title, roleId, experienceLevel, skills } = req.body || {};
  const rawDescription = jobDescription || description || content;

  if (!rawDescription || typeof rawDescription !== 'string' || !rawDescription.trim()) {
    return errorResponse(res, 'Job description is required and must be a non-empty string.', 400);
  }

  const trimmedDescription = rawDescription.trim();
  if (trimmedDescription.length < 5) {
    return errorResponse(res, 'Job description must be at least 5 characters long.', 400);
  }

  if (trimmedDescription.length > 50000) {
    return errorResponse(res, 'Job description cannot exceed 50,000 characters.', 400);
  }

  if (title !== undefined && title !== null) {
    if (typeof title !== 'string') {
      return errorResponse(res, 'Title must be a string.', 400);
    }
    if (title.trim().length > 150) {
      return errorResponse(res, 'Title cannot exceed 150 characters.', 400);
    }
    req.body.title = title.trim();
  }

  if (roleId !== undefined && roleId !== null) {
    if (typeof roleId !== 'string') {
      return errorResponse(res, 'Role identifier (roleId) must be a string.', 400);
    }
    req.body.roleId = roleId.trim();
  }

  if (experienceLevel !== undefined && experienceLevel !== null) {
    if (typeof experienceLevel !== 'string') {
      return errorResponse(res, 'Experience level must be a string.', 400);
    }
    req.body.experienceLevel = experienceLevel.trim();
  }

  if (skills !== undefined && skills !== null) {
    let parsedSkills = skills;
    if (typeof parsedSkills === 'string') {
      parsedSkills = parsedSkills.split(',').map((s) => s.trim()).filter(Boolean);
    }
    if (!Array.isArray(parsedSkills)) {
      return errorResponse(res, 'Skills must be an array of strings or a comma-separated string.', 400);
    }
    req.body.skills = parsedSkills.map((s) => String(s).trim()).filter(Boolean);
  }

  req.body.jobDescription = trimmedDescription;
  return next();
};

/**
 * Validates the payload for updating an existing job description.
 */
const validateUpdateJobDescription = (req, res, next) => {
  const { jobDescription, description, content, title, roleId, experienceLevel, skills, company } = req.body || {};
  const rawDescription =
    jobDescription !== undefined ? jobDescription : description !== undefined ? description : content;

  if (
    rawDescription === undefined &&
    title === undefined &&
    roleId === undefined &&
    experienceLevel === undefined &&
    skills === undefined &&
    company === undefined
  ) {
    return errorResponse(res, 'At least one field to update must be provided.', 400);
  }

  if (rawDescription !== undefined) {
    if (typeof rawDescription !== 'string' || !rawDescription.trim()) {
      return errorResponse(res, 'Job description cannot be empty.', 400);
    }
    const trimmedDescription = rawDescription.trim();
    if (trimmedDescription.length < 5) {
      return errorResponse(res, 'Job description must be at least 5 characters long.', 400);
    }
    if (trimmedDescription.length > 50000) {
      return errorResponse(res, 'Job description cannot exceed 50,000 characters.', 400);
    }
    req.body.jobDescription = trimmedDescription;
  }

  if (title !== undefined && title !== null) {
    if (typeof title !== 'string' || !title.trim()) {
      return errorResponse(res, 'Title cannot be empty.', 400);
    }
    if (title.trim().length > 150) {
      return errorResponse(res, 'Title cannot exceed 150 characters.', 400);
    }
    req.body.title = title.trim();
  }

  if (roleId !== undefined && roleId !== null) {
    if (typeof roleId !== 'string') {
      return errorResponse(res, 'Role identifier (roleId) must be a string.', 400);
    }
    req.body.roleId = roleId.trim();
  }

  if (experienceLevel !== undefined && experienceLevel !== null) {
    if (typeof experienceLevel !== 'string') {
      return errorResponse(res, 'Experience level must be a string.', 400);
    }
    req.body.experienceLevel = experienceLevel.trim();
  }

  if (skills !== undefined && skills !== null) {
    let parsedSkills = skills;
    if (typeof parsedSkills === 'string') {
      parsedSkills = parsedSkills.split(',').map((s) => s.trim()).filter(Boolean);
    }
    if (!Array.isArray(parsedSkills)) {
      return errorResponse(res, 'Skills must be an array of strings or a comma-separated string.', 400);
    }
    req.body.skills = parsedSkills.map((s) => String(s).trim()).filter(Boolean);
  }

  return next();
};

/**
 * Validates the payload for submitting/saving a job description in a mock interview session.
 * Providing a specific job description is optional (allowing standard questions if skipped).
 * If provided, enforces string formatting and maximum length.
 */
const validateSaveJobDescription = (req, res, next) => {
  const { jobDescription, description, content, title, roleId, experienceLevel, skills } = req.body || {};
  const rawDescription =
    jobDescription !== undefined ? jobDescription : description !== undefined ? description : content;

  if (rawDescription !== undefined && rawDescription !== null) {
    if (typeof rawDescription !== 'string') {
      return errorResponse(res, 'Job description must be a string.', 400);
    }
    const trimmed = rawDescription.trim();
    if (trimmed.length > 50000) {
      return errorResponse(res, 'Job description cannot exceed 50,000 characters.', 400);
    }
    req.body.jobDescription = trimmed;
  } else {
    req.body.jobDescription = '';
  }

  if (title !== undefined && title !== null) {
    if (typeof title !== 'string') {
      return errorResponse(res, 'Title must be a string.', 400);
    }
    req.body.title = title.trim();
  }

  if (roleId !== undefined && roleId !== null) {
    if (typeof roleId !== 'string') {
      return errorResponse(res, 'Role identifier (roleId) must be a string.', 400);
    }
    req.body.roleId = roleId.trim();
  }

  if (skills !== undefined && skills !== null) {
    let parsedSkills = skills;
    if (typeof parsedSkills === 'string') {
      parsedSkills = parsedSkills.split(',').map((s) => s.trim()).filter(Boolean);
    }
    if (Array.isArray(parsedSkills)) {
      req.body.skills = parsedSkills.map((s) => String(s).trim()).filter(Boolean);
    }
  }

  return next();
};

/**
 * Validates the payload for AI job description analysis.
 */
const validateAnalyzeJobDescription = (req, res, next) => {
  const { jobDescription, description, content, roleId, roleTitle, title, category, skills } = req.body || {};
  const rawDescription =
    jobDescription !== undefined ? jobDescription : description !== undefined ? description : content;

  if (!rawDescription || typeof rawDescription !== 'string' || !rawDescription.trim()) {
    return errorResponse(res, 'Job description is required for analysis.', 400);
  }

  const trimmed = rawDescription.trim();
  if (trimmed.length < 5) {
    return errorResponse(res, 'Job description must be at least 5 characters long.', 400);
  }

  if (trimmed.length > 50000) {
    return errorResponse(res, 'Job description cannot exceed 50,000 characters.', 400);
  }

  if (roleId !== undefined && roleId !== null && typeof roleId !== 'string') {
    return errorResponse(res, 'Role identifier (roleId) must be a string.', 400);
  }

  const resolvedTitle = roleTitle !== undefined ? roleTitle : title;
  if (resolvedTitle !== undefined && resolvedTitle !== null && typeof resolvedTitle !== 'string') {
    return errorResponse(res, 'Role title must be a string.', 400);
  }

  if (category !== undefined && category !== null && typeof category !== 'string') {
    return errorResponse(res, 'Category must be a string.', 400);
  }

  if (skills !== undefined && skills !== null) {
    let parsedSkills = skills;
    if (typeof parsedSkills === 'string') {
      parsedSkills = parsedSkills.split(',').map((s) => s.trim()).filter(Boolean);
    }
    if (!Array.isArray(parsedSkills)) {
      return errorResponse(res, 'Skills must be an array of strings or a comma-separated string.', 400);
    }
    req.body.skills = parsedSkills.map((s) => String(s).trim()).filter(Boolean);
  }

  req.body.jobDescription = trimmed;
  return next();
};

/**
 * Validates the payload for AI question generation integrated with a job description.
 */
const validateGenerateQuestions = (req, res, next) => {
  const {
    jobDescription,
    description,
    content,
    jdAnalysis,
    roleId,
    roleTitle,
    title,
    questionCount,
    focusType,
    difficulty,
    skills,
  } = req.body || {};

  const rawDescription =
    jobDescription !== undefined ? jobDescription : description !== undefined ? description : content;

  const hasJdText = typeof rawDescription === 'string' && rawDescription.trim().length > 0;
  const resolvedTitle = roleTitle !== undefined ? roleTitle : title;
  const hasRoleContext =
    (typeof resolvedTitle === 'string' && resolvedTitle.trim().length > 0) ||
    (jdAnalysis && typeof jdAnalysis === 'object');

  if (rawDescription !== undefined && rawDescription !== null && typeof rawDescription !== 'string') {
    return errorResponse(res, 'Job description must be a string.', 400);
  }

  if (hasJdText) {
    const trimmed = rawDescription.trim();
    if (trimmed.length < 5) {
      return errorResponse(res, 'Job description must be at least 5 characters long.', 400);
    }
    if (trimmed.length > 50000) {
      return errorResponse(res, 'Job description cannot exceed 50,000 characters.', 400);
    }
    req.body.jobDescription = trimmed;
  } else if (!hasRoleContext) {
    return errorResponse(res, 'Job description or role context is required to generate questions.', 400);
  }

  if (roleId !== undefined && roleId !== null && typeof roleId !== 'string') {
    return errorResponse(res, 'Role identifier (roleId) must be a string.', 400);
  }

  if (questionCount !== undefined && questionCount !== null) {
    const parsedCount = Number(questionCount);
    if (!Number.isInteger(parsedCount) || parsedCount < 1 || parsedCount > 10) {
      return errorResponse(res, 'Question count must be an integer between 1 and 10.', 400);
    }
  }

  if (focusType !== undefined && focusType !== null) {
    const allowedFocus = ['balanced', 'technical', 'behavioral', 'system_design'];
    if (typeof focusType !== 'string' || !allowedFocus.includes(focusType.trim().toLowerCase())) {
      return errorResponse(
        res,
        `Invalid focusType. Allowed values are: ${allowedFocus.join(', ')}.`,
        400
      );
    }
    req.body.focusType = focusType.trim().toLowerCase();
  }

  if (difficulty !== undefined && difficulty !== null) {
    const allowedDiff = ['mixed', 'easy', 'medium', 'hard'];
    if (typeof difficulty !== 'string' || !allowedDiff.includes(difficulty.trim().toLowerCase())) {
      return errorResponse(
        res,
        `Invalid difficulty. Allowed values are: ${allowedDiff.join(', ')}.`,
        400
      );
    }
    req.body.difficulty = difficulty.trim().toLowerCase();
  }

  if (skills !== undefined && skills !== null) {
    let parsedSkills = skills;
    if (typeof parsedSkills === 'string') {
      parsedSkills = parsedSkills.split(',').map((s) => s.trim()).filter(Boolean);
    }
    if (!Array.isArray(parsedSkills)) {
      return errorResponse(res, 'Skills must be an array of strings or a comma-separated string.', 400);
    }
    req.body.skills = parsedSkills.map((s) => String(s).trim()).filter(Boolean);
  }

  return next();
};

const ALLOWED_INTERVIEW_MODES = ['text', 'voice'];
const ALLOWED_PERSONAS = ['supportive', 'balanced', 'strict'];
const ALLOWED_FOCUS_TYPES = ['balanced', 'technical', 'behavioral', 'system_design'];
const ALLOWED_DIFFICULTIES = ['mixed', 'easy', 'medium', 'hard'];
const ALLOWED_SESSION_STATUSES = ['in_progress', 'completed', 'abandoned'];
const ALLOWED_CAPTURE_ACTIONS = ['draft', 'capture', 'submit', 'skip'];
const ALLOWED_CAPTURE_STATUSES = ['unanswered', 'draft', 'captured', 'submitted', 'skipped'];
const ALLOWED_TIMER_ACTIONS = ['sync', 'pause', 'resume', 'expire', 'reset'];
const MAX_RESPONSE_TEXT_LENGTH = 12000;

const isPlainObject = (val) => Boolean(val && typeof val === 'object' && !Array.isArray(val));

/**
 * Validates the payload for starting a new Mock Interview session.
 */
const validateStartSession = (req, res, next) => {
  const {
    roleId,
    roleTitle,
    jdId,
    jobDescription,
    description,
    content,
    questions,
    interviewMode,
    persona,
    focusType,
    difficulty,
    questionCount,
    candidateName,
  } = req.body || {};

  const rawJd =
    jobDescription !== undefined ? jobDescription : description !== undefined ? description : content;

  if (rawJd !== undefined && rawJd !== null && typeof rawJd !== 'string') {
    return errorResponse(res, 'Job description must be a string.', 400);
  }

  if (typeof rawJd === 'string' && rawJd.trim().length > 50000) {
    return errorResponse(res, 'Job description cannot exceed 50,000 characters.', 400);
  }

  if (questions !== undefined && questions !== null) {
    if (!Array.isArray(questions) || questions.length > 20) {
      return errorResponse(res, 'Questions must be an array with at most 20 items.', 400);
    }
    const invalidQuestion = questions.some(
      (q) => !q || typeof q !== 'object' || (!q.description && !q.question)
    );
    if (invalidQuestion) {
      return errorResponse(res, 'Each question must include a description or question text.', 400);
    }
  }

  const hasRoleOrJd =
    (typeof roleId === 'string' && roleId.trim().length > 0) ||
    (typeof roleTitle === 'string' && roleTitle.trim().length > 0) ||
    Boolean(jdId) ||
    Boolean(req.user && req.user.id) ||
    (typeof rawJd === 'string' && rawJd.trim().length >= 5) ||
    (Array.isArray(questions) && questions.length > 0);

  if (!hasRoleOrJd) {
    return errorResponse(
      res,
      'Provide a roleId, roleTitle, jdId, jobDescription, or questions list to start an interview session.',
      400
    );
  }

  if (interviewMode !== undefined && interviewMode !== null) {
    if (
      typeof interviewMode !== 'string' ||
      !ALLOWED_INTERVIEW_MODES.includes(interviewMode.trim().toLowerCase())
    ) {
      return errorResponse(
        res,
        `Invalid interviewMode. Allowed values are: ${ALLOWED_INTERVIEW_MODES.join(', ')}.`,
        400
      );
    }
    req.body.interviewMode = interviewMode.trim().toLowerCase();
  }

  if (persona !== undefined && persona !== null) {
    if (typeof persona !== 'string' || !ALLOWED_PERSONAS.includes(persona.trim().toLowerCase())) {
      return errorResponse(
        res,
        `Invalid persona. Allowed values are: ${ALLOWED_PERSONAS.join(', ')}.`,
        400
      );
    }
    req.body.persona = persona.trim().toLowerCase();
  }

  if (focusType !== undefined && focusType !== null) {
    if (typeof focusType !== 'string' || !ALLOWED_FOCUS_TYPES.includes(focusType.trim().toLowerCase())) {
      return errorResponse(
        res,
        `Invalid focusType. Allowed values are: ${ALLOWED_FOCUS_TYPES.join(', ')}.`,
        400
      );
    }
    req.body.focusType = focusType.trim().toLowerCase();
  }

  if (difficulty !== undefined && difficulty !== null) {
    if (typeof difficulty !== 'string' || !ALLOWED_DIFFICULTIES.includes(difficulty.trim().toLowerCase())) {
      return errorResponse(
        res,
        `Invalid difficulty. Allowed values are: ${ALLOWED_DIFFICULTIES.join(', ')}.`,
        400
      );
    }
    req.body.difficulty = difficulty.trim().toLowerCase();
  }

  if (questionCount !== undefined && questionCount !== null) {
    const parsedCount = Number(questionCount);
    if (!Number.isInteger(parsedCount) || parsedCount < 1 || parsedCount > 10) {
      return errorResponse(res, 'Question count must be an integer between 1 and 10.', 400);
    }
  }

  if (candidateName !== undefined && candidateName !== null && typeof candidateName !== 'string') {
    return errorResponse(res, 'Candidate name must be a string.', 400);
  }

  const { timeLimitSeconds, durationMinutes } = req.body || {};
  if (timeLimitSeconds !== undefined && timeLimitSeconds !== null) {
    const secs = Number(timeLimitSeconds);
    if (!Number.isFinite(secs) || secs < 60 || secs > 7200) {
      return errorResponse(res, 'timeLimitSeconds must be between 60 and 7200 seconds.', 400);
    }
  }
  if (durationMinutes !== undefined && durationMinutes !== null) {
    const mins = Number(durationMinutes);
    if (!Number.isFinite(mins) || mins < 1 || mins > 120) {
      return errorResponse(res, 'durationMinutes must be between 1 and 120 minutes.', 400);
    }
  }

  return next();
};

/**
 * Validates autosave / progress update payloads for an active Mock Interview session.
 */
const validateUpdateSessionProgress = (req, res, next) => {
  const {
    responses,
    responseRecords,
    currentQuestionIndex,
    durationSeconds,
    interviewMode,
    persona,
    status,
  } = req.body || {};

  if (
    responses === undefined &&
    responseRecords === undefined &&
    currentQuestionIndex === undefined &&
    durationSeconds === undefined &&
    interviewMode === undefined &&
    persona === undefined &&
    status === undefined
  ) {
    return errorResponse(res, 'At least one session progress field must be provided.', 400);
  }

  if (responses !== undefined && !isPlainObject(responses)) {
    return errorResponse(res, 'Responses must be a key-value map object.', 400);
  }

  if (responseRecords !== undefined && !isPlainObject(responseRecords)) {
    return errorResponse(res, 'responseRecords must be a key-value map object.', 400);
  }

  if (currentQuestionIndex !== undefined) {
    const idx = Number(currentQuestionIndex);
    if (!Number.isInteger(idx) || idx < 0) {
      return errorResponse(res, 'currentQuestionIndex must be a non-negative integer.', 400);
    }
  }

  if (durationSeconds !== undefined) {
    const secs = Number(durationSeconds);
    if (!Number.isFinite(secs) || secs < 0) {
      return errorResponse(res, 'durationSeconds must be a non-negative number.', 400);
    }
  }

  if (interviewMode !== undefined) {
    if (
      typeof interviewMode !== 'string' ||
      !ALLOWED_INTERVIEW_MODES.includes(interviewMode.trim().toLowerCase())
    ) {
      return errorResponse(
        res,
        `Invalid interviewMode. Allowed values are: ${ALLOWED_INTERVIEW_MODES.join(', ')}.`,
        400
      );
    }
    req.body.interviewMode = interviewMode.trim().toLowerCase();
  }

  if (persona !== undefined) {
    if (typeof persona !== 'string' || !ALLOWED_PERSONAS.includes(persona.trim().toLowerCase())) {
      return errorResponse(
        res,
        `Invalid persona. Allowed values are: ${ALLOWED_PERSONAS.join(', ')}.`,
        400
      );
    }
    req.body.persona = persona.trim().toLowerCase();
  }

  if (status !== undefined) {
    if (
      typeof status !== 'string' ||
      !ALLOWED_SESSION_STATUSES.includes(status.trim().toLowerCase())
    ) {
      return errorResponse(
        res,
        `Invalid status. Allowed values are: ${ALLOWED_SESSION_STATUSES.join(', ')}.`,
        400
      );
    }
    req.body.status = status.trim().toLowerCase();
  }

  return next();
};

/**
 * Validates candidate answer submission for an AI Agent conversational turn.
 */
const validateSessionTurn = (req, res, next) => {
  const { answer, candidateAnswer, questionIndex, durationSeconds } = req.body || {};
  const rawAnswer = answer !== undefined ? answer : candidateAnswer;

  if (typeof rawAnswer !== 'string' || !rawAnswer.trim()) {
    return errorResponse(res, 'Candidate answer is required and must be a non-empty string.', 400);
  }

  if (rawAnswer.trim().length > 12000) {
    return errorResponse(res, 'Candidate answer cannot exceed 12,000 characters.', 400);
  }

  if (questionIndex !== undefined && questionIndex !== null) {
    const idx = Number(questionIndex);
    if (!Number.isInteger(idx) || idx < 0) {
      return errorResponse(res, 'questionIndex must be a non-negative integer.', 400);
    }
  }

  if (durationSeconds !== undefined && durationSeconds !== null) {
    const secs = Number(durationSeconds);
    if (!Number.isFinite(secs) || secs < 0) {
      return errorResponse(res, 'durationSeconds must be a non-negative number.', 400);
    }
  }

  req.body.answer = rawAnswer.trim();
  return next();
};

/**
 * Validates hint request payloads for an active Mock Interview session.
 */
const validateSessionHint = (req, res, next) => {
  const { partialAnswer, questionIndex } = req.body || {};

  if (partialAnswer !== undefined && partialAnswer !== null) {
    if (typeof partialAnswer !== 'string') {
      return errorResponse(res, 'partialAnswer must be a string.', 400);
    }
    if (partialAnswer.length > 4000) {
      return errorResponse(res, 'partialAnswer cannot exceed 4,000 characters.', 400);
    }
  }

  if (questionIndex !== undefined && questionIndex !== null) {
    const idx = Number(questionIndex);
    if (!Number.isInteger(idx) || idx < 0) {
      return errorResponse(res, 'questionIndex must be a non-negative integer.', 400);
    }
  }

  return next();
};

/**
 * Validates session completion / submission payloads.
 */
const validateCompleteSession = (req, res, next) => {
  const { responses, responseRecords, durationSeconds } = req.body || {};

  if (responses !== undefined && responses !== null && !isPlainObject(responses)) {
    return errorResponse(res, 'Responses must be a key-value map object.', 400);
  }

  if (responseRecords !== undefined && responseRecords !== null && !isPlainObject(responseRecords)) {
    return errorResponse(res, 'responseRecords must be a key-value map object.', 400);
  }

  if (durationSeconds !== undefined && durationSeconds !== null) {
    const secs = Number(durationSeconds);
    if (!Number.isFinite(secs) || secs < 0) {
      return errorResponse(res, 'durationSeconds must be a non-negative number.', 400);
    }
  }

  return next();
};

/**
 * Validates capturing a candidate text response for a mock interview question.
 */
const validateCaptureResponse = (req, res, next) => {
  const body = req.body || {};
  const paramQuestionIndex = req.params?.questionIndex;
  const effectiveQuestionIndex =
    paramQuestionIndex !== undefined ? paramQuestionIndex : body.questionIndex;

  if (effectiveQuestionIndex !== undefined && effectiveQuestionIndex !== null) {
    const idx = Number(effectiveQuestionIndex);
    if (!Number.isInteger(idx) || idx < 0) {
      return errorResponse(res, 'questionIndex must be a non-negative integer.', 400);
    }
    req.body.questionIndex = idx;
  }

  const rawAnswer =
    body.answerText !== undefined
      ? body.answerText
      : body.answer !== undefined
        ? body.answer
        : body.responseText;

  if (body.captureAction !== undefined && body.captureAction !== null) {
    if (
      typeof body.captureAction !== 'string' ||
      !ALLOWED_CAPTURE_ACTIONS.includes(body.captureAction.trim().toLowerCase())
    ) {
      return errorResponse(
        res,
        `Invalid captureAction. Allowed values are: ${ALLOWED_CAPTURE_ACTIONS.join(', ')}.`,
        400
      );
    }
    req.body.captureAction = body.captureAction.trim().toLowerCase();
  }

  if (body.captureStatus !== undefined && body.captureStatus !== null) {
    if (
      typeof body.captureStatus !== 'string' ||
      !ALLOWED_CAPTURE_STATUSES.includes(body.captureStatus.trim().toLowerCase())
    ) {
      return errorResponse(
        res,
        `Invalid captureStatus. Allowed values are: ${ALLOWED_CAPTURE_STATUSES.join(', ')}.`,
        400
      );
    }
    req.body.captureStatus = body.captureStatus.trim().toLowerCase();
  }

  const hasBatchPayload =
    isPlainObject(body.responses) || isPlainObject(body.responseRecords);
  const isSkipAction =
    Boolean(body.isSkipped) ||
    req.body.captureAction === 'skip' ||
    req.body.captureStatus === 'skipped';

  if (body.responses !== undefined && !isPlainObject(body.responses)) {
    return errorResponse(res, 'Responses must be a key-value map object.', 400);
  }

  if (body.responseRecords !== undefined && !isPlainObject(body.responseRecords)) {
    return errorResponse(res, 'responseRecords must be a key-value map object.', 400);
  }

  if (rawAnswer !== undefined && rawAnswer !== null) {
    if (typeof rawAnswer !== 'string') {
      return errorResponse(res, 'Candidate response must be a string.', 400);
    }
    if (rawAnswer.length > MAX_RESPONSE_TEXT_LENGTH) {
      return errorResponse(
        res,
        `Candidate response cannot exceed ${MAX_RESPONSE_TEXT_LENGTH.toLocaleString()} characters.`,
        400
      );
    }
    if (req.body.captureAction === 'submit' && !isSkipAction && !rawAnswer.trim()) {
      return errorResponse(
        res,
        'Candidate response cannot be empty when submitting an answer.',
        400
      );
    }
  } else if (!hasBatchPayload && !isSkipAction) {
    return errorResponse(
      res,
      'Provide answerText (or responses / responseRecords) to capture a response.',
      400
    );
  }

  if (body.timeSpentSeconds !== undefined && body.timeSpentSeconds !== null) {
    const secs = Number(body.timeSpentSeconds);
    if (!Number.isFinite(secs) || secs < 0) {
      return errorResponse(res, 'timeSpentSeconds must be a non-negative number.', 400);
    }
  }

  if (body.durationSeconds !== undefined && body.durationSeconds !== null) {
    const secs = Number(body.durationSeconds);
    if (!Number.isFinite(secs) || secs < 0) {
      return errorResponse(res, 'durationSeconds must be a non-negative number.', 400);
    }
  }

  if (body.inputMode !== undefined && body.inputMode !== null) {
    if (
      typeof body.inputMode !== 'string' ||
      !ALLOWED_INTERVIEW_MODES.includes(body.inputMode.trim().toLowerCase())
    ) {
      return errorResponse(
        res,
        `Invalid inputMode. Allowed values are: ${ALLOWED_INTERVIEW_MODES.join(', ')}.`,
        400
      );
    }
    req.body.inputMode = body.inputMode.trim().toLowerCase();
  }

  return next();
};

/**
 * Validates questionIndex route param for response deletion/reset.
 */
const validateQuestionIndexParam = (req, res, next) => {
  const idx = Number(req.params?.questionIndex);
  if (!Number.isInteger(idx) || idx < 0) {
    return errorResponse(res, 'questionIndex parameter must be a non-negative integer.', 400);
  }
  req.params.questionIndex = idx;
  return next();
};

/**
 * Validates interview timer synchronization, pause, resume, and expiry payloads.
 */
const validateSessionTimer = (req, res, next) => {
  const {
    action,
    elapsedSeconds,
    durationSeconds,
    timeLimitSeconds,
    graceSeconds,
    questionIndex,
    questionTimeSpentSeconds,
    currentQuestionIndex,
  } = req.body || {};

  if (action !== undefined && action !== null) {
    if (
      typeof action !== 'string' ||
      !ALLOWED_TIMER_ACTIONS.includes(action.trim().toLowerCase())
    ) {
      return errorResponse(
        res,
        `Invalid timer action. Allowed values are: ${ALLOWED_TIMER_ACTIONS.join(', ')}.`,
        400
      );
    }
    req.body.action = action.trim().toLowerCase();
  }

  const rawElapsed = elapsedSeconds !== undefined ? elapsedSeconds : durationSeconds;
  if (rawElapsed !== undefined && rawElapsed !== null) {
    const secs = Number(rawElapsed);
    if (!Number.isFinite(secs) || secs < 0) {
      return errorResponse(res, 'elapsedSeconds must be a non-negative number.', 400);
    }
  }

  if (timeLimitSeconds !== undefined && timeLimitSeconds !== null) {
    const secs = Number(timeLimitSeconds);
    if (!Number.isFinite(secs) || secs < 60 || secs > 7200) {
      return errorResponse(res, 'timeLimitSeconds must be between 60 and 7200 seconds.', 400);
    }
  }

  if (graceSeconds !== undefined && graceSeconds !== null) {
    const secs = Number(graceSeconds);
    if (!Number.isFinite(secs) || secs < 0 || secs > 1800) {
      return errorResponse(res, 'graceSeconds must be between 0 and 1800 seconds.', 400);
    }
  }

  if (questionIndex !== undefined && questionIndex !== null) {
    const idx = Number(questionIndex);
    if (!Number.isInteger(idx) || idx < 0) {
      return errorResponse(res, 'questionIndex must be a non-negative integer.', 400);
    }
  }

  if (currentQuestionIndex !== undefined && currentQuestionIndex !== null) {
    const idx = Number(currentQuestionIndex);
    if (!Number.isInteger(idx) || idx < 0) {
      return errorResponse(res, 'currentQuestionIndex must be a non-negative integer.', 400);
    }
  }

  if (questionTimeSpentSeconds !== undefined && questionTimeSpentSeconds !== null) {
    const secs = Number(questionTimeSpentSeconds);
    if (!Number.isFinite(secs) || secs < 0) {
      return errorResponse(res, 'questionTimeSpentSeconds must be a non-negative number.', 400);
    }
  }

  return next();
};

/**
 * Validates payloads for loading or refreshing JD-based questions into an active session.
 */
const validateLoadSessionJdQuestions = (req, res, next) => {
  const {
    jobDescription,
    description,
    content,
    questionCount,
    focusType,
    difficulty,
  } = req.body || {};

  const rawJd =
    jobDescription !== undefined ? jobDescription : description !== undefined ? description : content;

  if (rawJd !== undefined && rawJd !== null) {
    if (typeof rawJd !== 'string') {
      return errorResponse(res, 'Job description must be a string.', 400);
    }
    if (rawJd.trim().length > 50000) {
      return errorResponse(res, 'Job description cannot exceed 50,000 characters.', 400);
    }
  }

  if (questionCount !== undefined && questionCount !== null) {
    const parsedCount = Number(questionCount);
    if (!Number.isInteger(parsedCount) || parsedCount < 1 || parsedCount > 10) {
      return errorResponse(res, 'Question count must be an integer between 1 and 10.', 400);
    }
  }

  if (focusType !== undefined && focusType !== null) {
    if (typeof focusType !== 'string' || !ALLOWED_FOCUS_TYPES.includes(focusType.trim().toLowerCase())) {
      return errorResponse(
        res,
        `Invalid focusType. Allowed values are: ${ALLOWED_FOCUS_TYPES.join(', ')}.`,
        400
      );
    }
    req.body.focusType = focusType.trim().toLowerCase();
  }

  if (difficulty !== undefined && difficulty !== null) {
    if (typeof difficulty !== 'string' || !ALLOWED_DIFFICULTIES.includes(difficulty.trim().toLowerCase())) {
      return errorResponse(
        res,
        `Invalid difficulty. Allowed values are: ${ALLOWED_DIFFICULTIES.join(', ')}.`,
        400
      );
    }
    req.body.difficulty = difficulty.trim().toLowerCase();
  }

  return next();
};

/**
 * Validates multipart metadata for uploading a mock interview audio recording.
 * Must run after Multer (`uploadInterviewAudio`) so `req.file` and `req.body` are parsed.
 */
const validateUploadAudio = (req, res, next) => {
  if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
    return errorResponse(res, 'An audio file (field "audio") is required.', 400);
  }

  const rawIndex =
    req.params?.questionIndex !== undefined
      ? req.params.questionIndex
      : req.body?.questionIndex;

  if (rawIndex === undefined || rawIndex === null || String(rawIndex).trim() === '') {
    return errorResponse(res, 'questionIndex is required when uploading audio.', 400);
  }

  const idx = Number(rawIndex);
  if (!Number.isInteger(idx) || idx < 0) {
    return errorResponse(res, 'questionIndex must be a non-negative integer.', 400);
  }

  const rawDurationMs =
    req.body?.durationMs !== undefined ? req.body.durationMs : req.body?.audioDurationMs;
  if (rawDurationMs !== undefined && rawDurationMs !== null && String(rawDurationMs).trim() !== '') {
    const ms = Number(rawDurationMs);
    if (!Number.isFinite(ms) || ms < 0) {
      return errorResponse(res, 'durationMs must be a non-negative number.', 400);
    }
  }

  if (
    req.body?.timeSpentSeconds !== undefined &&
    req.body.timeSpentSeconds !== null &&
    String(req.body.timeSpentSeconds).trim() !== ''
  ) {
    const secs = Number(req.body.timeSpentSeconds);
    if (!Number.isFinite(secs) || secs < 0) {
      return errorResponse(res, 'timeSpentSeconds must be a non-negative number.', 400);
    }
  }

  if (
    req.body?.durationSeconds !== undefined &&
    req.body.durationSeconds !== null &&
    String(req.body.durationSeconds).trim() !== ''
  ) {
    const secs = Number(req.body.durationSeconds);
    if (!Number.isFinite(secs) || secs < 0) {
      return errorResponse(res, 'durationSeconds must be a non-negative number.', 400);
    }
  }

  return next();
};

/**
 * Validates multipart metadata for transcribing a mock interview audio recording.
 * Must run after Multer (`uploadInterviewAudio`) so `req.file` and `req.body` are parsed.
 */
const validateTranscribeAudio = (req, res, next) => {
  const rawIndex =
    req.params?.questionIndex !== undefined
      ? req.params.questionIndex
      : req.body?.questionIndex;

  const hasSessionQuestionTarget =
    Boolean(req.params?.id) &&
    rawIndex !== undefined &&
    rawIndex !== null &&
    String(rawIndex).trim() !== '';

  if ((!req.file || !req.file.buffer || req.file.buffer.length === 0) && !hasSessionQuestionTarget) {
    return errorResponse(res, 'An audio file (field "audio") is required.', 400);
  }

  if (rawIndex !== undefined && rawIndex !== null && String(rawIndex).trim() !== '') {
    const idx = Number(rawIndex);
    if (!Number.isInteger(idx) || idx < 0) {
      return errorResponse(res, 'questionIndex must be a non-negative integer.', 400);
    }
  }

  if (req.body?.language !== undefined && req.body.language !== null) {
    if (typeof req.body.language !== 'string' || req.body.language.trim().length > 20) {
      return errorResponse(res, 'language must be a valid short language code.', 400);
    }
  }

  return next();
};

/**
 * Validates JSON body for transcript processing requests.
 */
const validateProcessTranscript = (req, res, next) => {
  const { transcript, text, answerText, durationMs, removeFillers } = req.body || {};
  const rawText = transcript !== undefined ? transcript : text !== undefined ? text : answerText;

  if (rawText !== undefined && rawText !== null && typeof rawText !== 'string') {
    return errorResponse(res, 'transcript must be a string.', 400);
  }

  if (typeof rawText === 'string' && rawText.length > 12000) {
    return errorResponse(res, 'transcript must not exceed 12000 characters.', 400);
  }

  if (!req.params?.id && (rawText === undefined || rawText === null)) {
    return errorResponse(res, 'transcript text is required.', 400);
  }

  if (durationMs !== undefined && durationMs !== null && durationMs !== '') {
    const parsed = Number(durationMs);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return errorResponse(res, 'durationMs must be a non-negative number.', 400);
    }
  }

  if (removeFillers !== undefined && typeof removeFillers !== 'boolean') {
    return errorResponse(res, 'removeFillers must be a boolean.', 400);
  }

  return next();
};

/**
 * Validates JSON body for Text-to-Speech synthesis requests.
 */
const validateTextToSpeech = (req, res, next) => {
  const { text, voiceName, persona, language } = req.body || {};

  if (text !== undefined && text !== null) {
    if (typeof text !== 'string') {
      return errorResponse(res, 'text must be a string.', 400);
    }
    if (!req.params?.id && !text.trim()) {
      return errorResponse(res, 'text is required for text-to-speech synthesis.', 400);
    }
    if (text.length > 3000) {
      return errorResponse(res, 'text must not exceed 3000 characters.', 400);
    }
  } else if (!req.params?.id) {
    return errorResponse(res, 'text is required for text-to-speech synthesis.', 400);
  }

  if (voiceName !== undefined && voiceName !== null && typeof voiceName !== 'string') {
    return errorResponse(res, 'voiceName must be a string.', 400);
  }

  if (persona !== undefined && persona !== null && typeof persona !== 'string') {
    return errorResponse(res, 'persona must be a string.', 400);
  }

  if (language !== undefined && language !== null) {
    if (typeof language !== 'string' || language.trim().length > 20) {
      return errorResponse(res, 'language must be a valid short language code.', 400);
    }
  }

  return next();
};

module.exports = {
  ALLOWED_CATEGORIES,
  validateCreateRole,
  validateUpdateRole,
  validateUserRoleAccess,
  validateCreateJobDescription,
  validateUpdateJobDescription,
  validateSaveJobDescription,
  validateAnalyzeJobDescription,
  validateGenerateQuestions,
  validateStartSession,
  validateUpdateSessionProgress,
  validateSessionTurn,
  validateSessionHint,
  validateCompleteSession,
  validateCaptureResponse,
  validateQuestionIndexParam,
  validateSessionTimer,
  validateLoadSessionJdQuestions,
  validateUploadAudio,
  validateTranscribeAudio,
  validateProcessTranscript,
  validateTextToSpeech,
};


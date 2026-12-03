const geminiService = require('./geminiService');
const {
  DEFAULT_AGENT_CONFIG,
  resolveAgentConfig,
  resolveTrackKey,
  buildAgentSystemPrompt,
  buildSessionOpeningPrompt,
  buildInterviewTurnPrompt,
  buildCoachingHintPrompt,
  buildAnswerEvaluationPrompt,
  buildSessionEvaluationPrompt,
  getPromptConfiguration,
} = require('../config/mockInterviewPrompts');

const clampScore = (value, fallback = 70) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
};

const cleanTextList = (value, maxItems = 4, fallback = []) => {
  if (!Array.isArray(value)) return fallback;
  const cleaned = value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean)
    .slice(0, maxItems);
  return cleaned.length > 0 ? cleaned : fallback;
};

const sanitizeForVoice = (text = '') =>
  String(text || '')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/[*_`#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const formatAgentSpeech = (text, mode) => {
  const trimmed = String(text || '').trim();
  return mode === 'voice' ? sanitizeForVoice(trimmed) : trimmed;
};

const extractJdSkills = (context = {}) => {
  const fromAnalysis = Array.isArray(context.jdAnalysis?.technicalSkills)
    ? context.jdAnalysis.technicalSkills
    : [];
  const fromRole = Array.isArray(context.roleProfile?.skills)
    ? context.roleProfile.skills
    : [];
  return [...new Set([...fromAnalysis, ...fromRole].map((s) => String(s || '').trim()).filter(Boolean))];
};

const scoreAnswerDeterministically = (answer = '', question = {}, jdSkills = []) => {
  const cleanAnswer = String(answer || '').trim();
  if (!cleanAnswer) {
    return {
      score: 15,
      wordCount: 0,
      matchedKeywords: [],
      hasExamples: false,
      hasMetrics: false,
      hasTradeoffs: false,
    };
  }

  const words = cleanAnswer.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const lower = cleanAnswer.toLowerCase();

  const topicWords = String(question?.topic || question?.category || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);
  const candidateKeywords = [...new Set([...jdSkills.map((s) => s.toLowerCase()), ...topicWords])];
  const matchedKeywords = candidateKeywords.filter((kw) => kw && lower.includes(kw));

  const hasExamples = /\b(for example|when i|in my|we built|at my|situation|project|led|designed|implemented)\b/i.test(cleanAnswer);
  const hasMetrics = /\b(\d+%|\d+ms|\d+s|\d+x|\d+\s*(?:users|requests|rps|queries|hours|days))\b/i.test(cleanAnswer);
  const hasTradeoffs = /\b(trade-?off|versus|vs\.?|pros|cons|latency|throughput|scalab|consisten|availab|complexity)\b/i.test(cleanAnswer);

  let score = 45;
  if (wordCount >= 20) score += 10;
  if (wordCount >= 45) score += 10;
  if (wordCount >= 80) score += 6;
  if (matchedKeywords.length >= 1) score += 8;
  if (matchedKeywords.length >= 3) score += 6;
  if (hasExamples) score += 6;
  if (hasMetrics) score += 5;
  if (hasTradeoffs) score += 4;

  return {
    score: clampScore(score, 65),
    wordCount,
    matchedKeywords,
    hasExamples,
    hasMetrics,
    hasTradeoffs,
  };
};

/**
 * Stateful Mock Interview AI Agent configured with role/JD context, persona,
 * interview mode (text/voice), and centralized prompt builders.
 */
class MockInterviewAgent {
  constructor(context = {}) {
    this.candidateName =
      typeof context.candidateName === 'string' && context.candidateName.trim()
        ? context.candidateName.trim()
        : 'Candidate';
    this.roleProfile = context.roleProfile || {};
    this.roleTitle =
      context.roleTitle ||
      this.roleProfile.title ||
      context.jdAnalysis?.detectedRole ||
      'Target Role';
    this.jobDescription = String(context.jobDescription || '').slice(
      0,
      DEFAULT_AGENT_CONFIG.maxInputChars
    );
    this.jdAnalysis = context.jdAnalysis || null;
    this.questions = Array.isArray(context.questions)
      ? context.questions.map((q) => (q && typeof q === 'object' ? { ...q } : q))
      : [];
    this.config = resolveAgentConfig({
      interviewerName: context.interviewerName,
      persona: context.persona,
      interviewMode: context.interviewMode,
      focusType: context.focusType,
      difficulty: context.difficulty,
      maxFollowUpsPerQuestion: context.maxFollowUpsPerQuestion,
      temperatures: context.temperatures,
    });
    this.track = resolveTrackKey({
      track: context.track,
      roleProfile: this.roleProfile,
      jdAnalysis: this.jdAnalysis,
    });
    this.jdSkills = extractJdSkills(this);
    this.systemInstruction = buildAgentSystemPrompt({
      ...this.config,
      interviewMode: this.config.interviewMode,
      persona: this.config.persona.id,
      track: this.track,
      roleProfile: this.roleProfile,
      roleTitle: this.roleTitle,
      jdAnalysis: this.jdAnalysis,
    });
  }

  getSystemInstruction() {
    return this.systemInstruction;
  }

  getConfiguration() {
    return {
      interviewerName: this.config.interviewerName,
      persona: this.config.persona,
      interviewMode: this.config.interviewMode,
      focusType: this.config.focusType,
      difficulty: this.config.difficulty,
      track: this.track,
      maxFollowUpsPerQuestion: this.config.maxFollowUpsPerQuestion,
      temperatures: this.config.temperatures,
      roleTitle: this.roleTitle,
    };
  }

  /**
   * Attaches a generated or custom question set to this agent instance.
   * @param {Array<object>} questions
   * @returns {Array<object>}
   */
  setQuestions(questions = []) {
    this.questions = Array.isArray(questions)
      ? questions.map((q) => (q && typeof q === 'object' ? { ...q } : q))
      : [];
    return this.questions;
  }

  /**
   * Generates role- and JD-tailored mock interview questions through this AI Agent
   * using its configured system instruction, track, persona, and temperature.
   * @param {object} [params]
   * @returns {Promise<object>}
   */
  async generateQuestions(params = {}) {
    const {
      ALLOWED_FOCUS_TYPES,
      ALLOWED_DIFFICULTIES,
      buildFallbackQuestionsFromJD,
      normalizeGeneratedQuestions,
    } = require('./mockInterviewQuestionGeneratorService');

    const questionCount = Math.max(1, Math.min(10, parseInt(params.questionCount, 10) || 5));
    const rawFocus = String(params.focusType || this.config.focusType || 'balanced').toLowerCase();
    const focusType = ALLOWED_FOCUS_TYPES.includes(rawFocus) ? rawFocus : 'balanced';
    const rawDiff = String(params.difficulty || this.config.difficulty || 'mixed').toLowerCase();
    const difficulty = ALLOWED_DIFFICULTIES.includes(rawDiff) ? rawDiff : 'mixed';
    const excludeDescriptions = Array.isArray(params.excludeDescriptions)
      ? params.excludeDescriptions.slice(0, 20)
      : [];
    const variantSeed = Number(params.variantSeed) || 0;

    const fallbackQuestions =
      Array.isArray(params.fallbackQuestions) && params.fallbackQuestions.length > 0
        ? params.fallbackQuestions
        : buildFallbackQuestionsFromJD({
            analysis: this.jdAnalysis,
            roleProfile: this.roleProfile,
            roleTitle: this.roleTitle,
            questionCount,
            focusType,
            difficulty,
            excludeDescriptions,
            variantSeed,
          });

    let generationSource = 'fallback';
    let questions = fallbackQuestions;

    if (
      typeof geminiService.generateMockInterviewQuestions === 'function' &&
      process.env.GEMINI_API_KEY
    ) {
      try {
        const aiResult = await geminiService.generateMockInterviewQuestions(
          {
            jobDescription: this.jobDescription,
            roleProfile: {
              roleId: this.roleProfile.roleId || null,
              title: this.roleTitle,
              category: this.roleProfile.category || 'engineering',
              description: this.roleProfile.description || '',
              coreSkills: this.roleProfile.skills || [],
            },
            jdAnalysis: this.jdAnalysis
              ? {
                  detectedRole: this.jdAnalysis.detectedRole,
                  seniorityLevel: this.jdAnalysis.seniorityLevel,
                  yearsOfExperience: this.jdAnalysis.yearsOfExperience,
                  technicalSkills: this.jdAnalysis.technicalSkills,
                  softSkills: this.jdAnalysis.softSkills,
                  responsibilities: this.jdAnalysis.responsibilities,
                  experienceRequirements: this.jdAnalysis.experienceRequirements,
                  focusAreas: this.jdAnalysis.focusAreas,
                }
              : null,
            roleId: this.roleProfile.roleId || null,
            roleTitle: this.roleTitle,
            category: this.roleProfile.category || 'engineering',
            questionCount,
            focusType,
            difficulty,
            excludeDescriptions,
          },
          {
            systemInstruction: this.systemInstruction,
            temperature: this.config.temperatures.questionGeneration,
          }
        );

        questions = normalizeGeneratedQuestions(
          aiResult?.questions,
          fallbackQuestions,
          difficulty,
          this.roleTitle
        ).slice(0, questionCount);
        generationSource = 'gemini';
      } catch (err) {
        console.warn('MockInterviewAgent question generation failed, using role & JD fallback:', err.message);
      }
    }

    if (params.replaceQuestions !== false) {
      this.setQuestions(questions);
    }

    return {
      questions,
      generationSource,
      parameters: {
        questionCount,
        focusType,
        difficulty,
      },
    };
  }

  /**
   * Regenerates a single question in the agent's active question list while excluding
   * existing question descriptions to prevent duplicates.
   * @param {object} [params]
   * @returns {Promise<object>}
   */
  async regenerateQuestion(params = {}) {
    const excludeDescriptions = Array.isArray(params.excludeDescriptions)
      ? params.excludeDescriptions
      : this.questions.map((q) => q?.description || q?.question).filter(Boolean);

    const result = await this.generateQuestions({
      ...params,
      questionCount: 1,
      excludeDescriptions,
      replaceQuestions: false,
    });

    const replacement = result.questions[0] || null;
    if (replacement && this.questions.length > 0) {
      const targetIndex =
        params.questionId !== undefined
          ? this.questions.findIndex((q) => q?.id === params.questionId)
          : Number.isInteger(Number(params.questionIndex))
            ? Number(params.questionIndex)
            : -1;

      if (targetIndex >= 0 && targetIndex < this.questions.length) {
        const current = this.questions[targetIndex];
        const merged = {
          ...current,
          ...replacement,
          id: current.id ?? replacement.id,
          number: current.number ?? targetIndex + 1,
          title: current.title ?? `Question ${targetIndex + 1}`,
        };
        this.questions[targetIndex] = merged;
        return {
          question: merged,
          questions: this.questions,
          generationSource: result.generationSource,
        };
      }
    }

    return {
      question: replacement,
      questions: this.questions,
      generationSource: result.generationSource,
    };
  }

  async invokeJson(prompt, temperature, fallbackBuilder) {
    if (
      typeof geminiService.runMockInterviewAgentPrompt === 'function' &&
      process.env.GEMINI_API_KEY
    ) {
      try {
        const result = await geminiService.runMockInterviewAgentPrompt({
          systemInstruction: this.systemInstruction,
          prompt,
          responseMimeType: 'application/json',
          temperature,
        });
        if (result?.parsed && typeof result.parsed === 'object') {
          return { data: result.parsed, source: 'gemini' };
        }
      } catch (err) {
        console.warn('MockInterviewAgent Gemini call failed, using fallback:', err.message);
      }
    }
    return { data: fallbackBuilder(), source: 'fallback' };
  }

  /**
   * Opens a mock interview session and introduces the first question.
   * @param {object} [params]
   * @returns {Promise<object>}
   */
  async startSession(params = {}) {
    const firstQuestion = params.firstQuestion || this.questions[0] || null;
    const totalQuestions = params.totalQuestions || this.questions.length || 5;

    const prompt = buildSessionOpeningPrompt({
      candidateName: this.candidateName,
      roleTitle: this.roleTitle,
      roleProfile: this.roleProfile,
      interviewMode: this.config.interviewMode,
      totalQuestions,
      firstQuestion,
    });

    const { data, source } = await this.invokeJson(
      prompt,
      this.config.temperatures.opening,
      () => this.buildFallbackOpening(firstQuestion, totalQuestions)
    );

    const mode = this.config.interviewMode;
    const greeting =
      typeof data.greeting === 'string' && data.greeting.trim()
        ? data.greeting.trim()
        : `Welcome ${this.candidateName} to your ${this.roleTitle} mock interview.`;
    const sessionBrief =
      typeof data.sessionBrief === 'string' && data.sessionBrief.trim()
        ? data.sessionBrief.trim()
        : `We will cover ${totalQuestions} questions tailored to your target role and job description.`;
    const firstQText = firstQuestion?.description || firstQuestion?.question || '';
    const interviewerMessage =
      typeof data.interviewerMessage === 'string' && data.interviewerMessage.trim()
        ? data.interviewerMessage.trim()
        : `${greeting} ${sessionBrief}${firstQText ? ` Let's start with your first question: ${firstQText}` : ''}`;

    return {
      greeting: formatAgentSpeech(greeting, mode),
      sessionBrief: formatAgentSpeech(sessionBrief, mode),
      interviewerMessage: formatAgentSpeech(interviewerMessage, mode),
      interviewMode: mode,
      persona: this.config.persona.id,
      source,
    };
  }

  buildFallbackOpening(firstQuestion, totalQuestions) {
    const firstText = firstQuestion?.description || firstQuestion?.question || '';
    const greeting = `Hi ${this.candidateName}, I'm ${this.config.interviewerName}, your AI interviewer for this ${this.roleTitle} session.`;
    const sessionBrief = `We'll go through ${totalQuestions} role-aligned questions and explore your reasoning with follow-ups where helpful.`;
    const interviewerMessage = firstText
      ? `${greeting} ${sessionBrief} Here is your first question: ${firstText}`
      : `${greeting} ${sessionBrief} Let's begin whenever you're ready.`;
    return { greeting, sessionBrief, interviewerMessage };
  }

  /**
   * Processes a candidate's response and decides whether to probe with a follow-up,
   * clarify, advance to the next question, or conclude the interview.
   * @param {object} params
   * @returns {Promise<object>}
   */
  async respondToCandidate(params = {}) {
    const questionIndex = Number.isInteger(Number(params.questionIndex))
      ? Number(params.questionIndex)
      : 0;
    const followUpCount = Number.isInteger(Number(params.followUpCount))
      ? Math.max(0, Number(params.followUpCount))
      : 0;
    const currentQuestion = params.question || this.questions[questionIndex] || {};
    const totalQuestions = params.totalQuestions || this.questions.length || 5;
    const nextQuestion =
      params.nextQuestion !== undefined
        ? params.nextQuestion
        : this.questions[questionIndex + 1] || null;
    const candidateAnswer = String(params.answer ?? params.candidateAnswer ?? '').trim();

    if (!candidateAnswer) {
      const error = new Error('Candidate answer is required for an agent turn.');
      error.statusCode = 400;
      throw error;
    }

    const prompt = buildInterviewTurnPrompt({
      questionIndex,
      totalQuestions,
      followUpCount,
      maxFollowUpsPerQuestion: this.config.maxFollowUpsPerQuestion,
      currentQuestion,
      nextQuestion,
      candidateAnswer: candidateAnswer.slice(0, DEFAULT_AGENT_CONFIG.maxInputChars),
      conversationHistory: params.conversationHistory,
    });

    const { data, source } = await this.invokeJson(
      prompt,
      this.config.temperatures.interviewerTurn,
      () =>
        this.buildFallbackTurn({
          currentQuestion,
          nextQuestion,
          candidateAnswer,
          followUpCount,
        })
    );

    const allowedActions = ['follow_up', 'next_question', 'clarify', 'conclude'];
    let action = allowedActions.includes(data.action) ? data.action : 'next_question';

    if (action === 'follow_up' && followUpCount >= this.config.maxFollowUpsPerQuestion) {
      action = nextQuestion ? 'next_question' : 'conclude';
    }
    if (action === 'next_question' && !nextQuestion) {
      action = 'conclude';
    }

    const shouldAdvance = action === 'next_question' || action === 'conclude';
    const mode = this.config.interviewMode;
    const followUpQuestion =
      action === 'follow_up' && typeof data.followUpQuestion === 'string' && data.followUpQuestion.trim()
        ? formatAgentSpeech(data.followUpQuestion, mode)
        : null;

    const defaultMessage = shouldAdvance
      ? nextQuestion
        ? `Thank you for sharing that. Let's move on to the next question: ${nextQuestion.description || nextQuestion.question || ''}`
        : 'Thank you for completing all the interview questions. Let us wrap up and review your performance.'
      : followUpQuestion || 'Could you elaborate a bit more on the trade-offs and concrete outcomes in your approach?';

    const interviewerMessage =
      typeof data.interviewerMessage === 'string' && data.interviewerMessage.trim()
        ? formatAgentSpeech(data.interviewerMessage, mode)
        : formatAgentSpeech(defaultMessage, mode);

    const signal = data.answerSignal || {};
    return {
      action,
      shouldAdvance,
      interviewerMessage,
      followUpQuestion,
      microFeedback:
        typeof data.microFeedback === 'string' && data.microFeedback.trim()
          ? data.microFeedback.trim()
          : 'Good foundation; tying your explanation to concrete metrics and trade-offs adds clarity.',
      answerSignal: {
        clarity: clampScore(signal.clarity, 72),
        depth: clampScore(signal.depth, 70),
        jdAlignment: clampScore(signal.jdAlignment, 72),
        completeness: clampScore(signal.completeness, 70),
      },
      source,
    };
  }

  buildFallbackTurn({ currentQuestion, nextQuestion, candidateAnswer, followUpCount }) {
    const metrics = scoreAnswerDeterministically(candidateAnswer, currentQuestion, this.jdSkills);
    const canFollowUp = followUpCount < this.config.maxFollowUpsPerQuestion;
    const needsDepth = metrics.wordCount < 25 || (!metrics.hasTradeoffs && !metrics.hasExamples);

    if (canFollowUp && needsDepth) {
      const topic = currentQuestion?.topic || currentQuestion?.category || this.roleTitle;
      const followUpQuestion = `Could you walk through a concrete example or key trade-off you considered regarding ${topic}?`;
      return {
        action: 'follow_up',
        shouldAdvance: false,
        followUpQuestion,
        interviewerMessage: `Thanks for starting on that. ${followUpQuestion}`,
        microFeedback: 'Your answer introduces the direction well; adding a concrete example or trade-off will strengthen it.',
        answerSignal: {
          clarity: clampScore(metrics.score + 4),
          depth: clampScore(metrics.score - 8),
          jdAlignment: clampScore(metrics.matchedKeywords.length > 0 ? metrics.score + 5 : metrics.score - 5),
          completeness: clampScore(metrics.score - 10),
        },
      };
    }

    const action = nextQuestion ? 'next_question' : 'conclude';
    const nextText = nextQuestion?.description || nextQuestion?.question || '';
    return {
      action,
      shouldAdvance: true,
      followUpQuestion: null,
      interviewerMessage: nextQuestion
        ? `Thank you, that covers the key points well. Let's move to the next question: ${nextText}`
        : 'Thank you for your thoughtful responses throughout this session. We are ready to finalize your evaluation.',
      microFeedback: metrics.hasTradeoffs || metrics.hasMetrics
        ? 'Strong grounding in practical reasoning and trade-offs.'
        : 'Clear explanation; quantifying outcomes is always a helpful bonus.',
      answerSignal: {
        clarity: clampScore(metrics.score + 2),
        depth: clampScore(metrics.score),
        jdAlignment: clampScore(metrics.matchedKeywords.length > 0 ? metrics.score + 4 : metrics.score),
        completeness: clampScore(metrics.score),
      },
    };
  }

  /**
   * Generates a non-spoiler coaching hint tailored to the current question and partial answer.
   * @param {object} params
   * @returns {Promise<object>}
   */
  async provideHint(params = {}) {
    const question = params.question || this.questions[0] || {};
    const partialAnswer = String(params.partialAnswer || '').slice(0, 4000);

    const prompt = buildCoachingHintPrompt({
      question,
      partialAnswer,
      jdSkills: this.jdSkills,
    });

    const { data, source } = await this.invokeJson(
      prompt,
      this.config.temperatures.hint,
      () => ({
        hint:
          question?.hint ||
          `Break your answer down into context, architectural or process choices, trade-offs, and measurable impact for ${question?.topic || this.roleTitle}.`,
        keyPoints: [
          `Connect your approach to ${this.jdSkills[0] || 'core role fundamentals'}`,
          'Explain key trade-offs and edge cases',
          'Highlight concrete outcomes or metrics',
        ],
        exampleStructure: 'Context -> Approach & Trade-offs -> Edge Cases -> Measurable Outcome',
      })
    );

    return {
      hint:
        typeof data.hint === 'string' && data.hint.trim()
          ? data.hint.trim()
          : question?.hint || 'Focus on structure, concrete examples, and clear trade-offs.',
      keyPoints: cleanTextList(data.keyPoints, 3, [
        'Explain your reasoning step-by-step',
        'Discuss trade-offs and edge cases',
      ]),
      exampleStructure:
        typeof data.exampleStructure === 'string' && data.exampleStructure.trim()
          ? data.exampleStructure.trim()
          : 'Situation -> Approach -> Trade-offs -> Outcome',
      source,
    };
  }

  /**
   * Evaluates a single question-and-answer pair using the configured rubric.
   * @param {object} params
   * @returns {Promise<object>}
   */
  async evaluateAnswer(params = {}) {
    const question = params.question || {};
    const answer = String(params.answer || '').slice(0, DEFAULT_AGENT_CONFIG.maxInputChars);

    const prompt = buildAnswerEvaluationPrompt({
      question,
      answer,
      roleTitle: this.roleTitle,
      seniorityLevel: this.jdAnalysis?.seniorityLevel || 'Mid-Level',
      jdSkills: this.jdSkills,
    });

    const { data, source } = await this.invokeJson(
      prompt,
      this.config.temperatures.evaluation,
      () => this.buildFallbackAnswerEvaluation(question, answer)
    );

    const rubric = data.rubric || {};
    const score = clampScore(data.score, 70);
    return {
      score,
      rubric: {
        technicalDepth: clampScore(rubric.technicalDepth, score),
        communicationClarity: clampScore(rubric.communicationClarity, score),
        problemSolving: clampScore(rubric.problemSolving, score),
        jdAlignment: clampScore(rubric.jdAlignment, score),
      },
      strengths: cleanTextList(data.strengths, 3, ['Addressed the core prompt directly.']),
      areasToImprove: cleanTextList(data.areasToImprove, 3, [
        'Include more concrete metrics, edge cases, or trade-off comparisons.',
      ]),
      improvedAnswerGuidance:
        typeof data.improvedAnswerGuidance === 'string' && data.improvedAnswerGuidance.trim()
          ? data.improvedAnswerGuidance.trim()
          : 'Anchor your answer with a real scenario, compare alternatives explicitly, and quantify the result.',
      source,
    };
  }

  buildFallbackAnswerEvaluation(question, answer) {
    const metrics = scoreAnswerDeterministically(answer, question, this.jdSkills);
    const strengths = [];
    const areasToImprove = [];

    if (metrics.wordCount >= 30) strengths.push('Provided a detailed, structured explanation.');
    if (metrics.matchedKeywords.length > 0) {
      strengths.push(`Referenced relevant competencies (${metrics.matchedKeywords.slice(0, 3).join(', ')}).`);
    }
    if (metrics.hasExamples) strengths.push('Grounded the response in practical experience.');
    if (strengths.length === 0) {
      strengths.push(metrics.wordCount > 0 ? 'Attempted to address the prompt.' : 'No substantive response provided.');
    }

    if (!metrics.hasTradeoffs) areasToImprove.push('Explicitly compare alternative approaches and trade-offs.');
    if (!metrics.hasMetrics) areasToImprove.push('Add measurable outcomes (latency, reliability, or delivery metrics).');
    if (metrics.wordCount < 25) areasToImprove.push('Expand on implementation details and edge-case handling.');

    return {
      score: metrics.score,
      rubric: {
        technicalDepth: clampScore(metrics.hasTradeoffs ? metrics.score + 4 : metrics.score - 4),
        communicationClarity: clampScore(metrics.wordCount >= 20 ? metrics.score + 3 : metrics.score - 8),
        problemSolving: clampScore(metrics.score),
        jdAlignment: clampScore(metrics.matchedKeywords.length > 0 ? metrics.score + 5 : metrics.score - 6),
      },
      strengths: strengths.slice(0, 3),
      areasToImprove: areasToImprove.slice(0, 3),
      improvedAnswerGuidance:
        'Use a clear structure: state assumptions, walk through your core design or STAR steps, justify trade-offs, and finish with measurable impact.',
    };
  }

  /**
   * Produces the final comprehensive interview performance analysis across all Q&A pairs.
   * @param {object} params
   * @returns {Promise<object>}
   */
  async evaluateSession(params = {}) {
    const qaPairs = Array.isArray(params.qaPairs) ? params.qaPairs : [];
    const durationSeconds = params.durationSeconds ?? null;

    const prompt = buildSessionEvaluationPrompt({
      candidateName: this.candidateName,
      roleTitle: this.roleTitle,
      seniorityLevel: this.jdAnalysis?.seniorityLevel || 'Mid-Level',
      interviewMode: this.config.interviewMode,
      durationSeconds,
      jdSkills: this.jdSkills,
      qaPairs,
    });

    const { data, source } = await this.invokeJson(
      prompt,
      this.config.temperatures.evaluation,
      () => this.buildFallbackSessionEvaluation(qaPairs)
    );

    const overallScore = clampScore(data.overallScore, 72);
    const dist = data.skillsDistribution || {};
    const suggestions = Array.isArray(data.improvementSuggestions)
      ? data.improvementSuggestions
          .filter((item) => item && typeof item.title === 'string' && item.title.trim())
          .slice(0, 4)
          .map((item) => ({
            title: item.title.trim(),
            description:
              typeof item.description === 'string' && item.description.trim()
                ? item.description.trim()
                : 'Practice structured explanations with concrete metrics.',
            priority: String(item.priority || '').toLowerCase() === 'medium' ? 'Medium' : 'High',
          }))
      : [];

    const questionEvaluations = Array.isArray(data.questionEvaluations)
      ? data.questionEvaluations.map((qe, idx) => ({
          questionId: qe?.questionId ?? idx + 1,
          topic: typeof qe?.topic === 'string' && qe.topic.trim() ? qe.topic.trim() : `Question ${idx + 1}`,
          score: clampScore(qe?.score, overallScore),
          strengths: cleanTextList(qe?.strengths, 2, ['Clear attempt on core topic.']),
          areasToImprove: cleanTextList(qe?.areasToImprove, 2, ['Deepen trade-off and edge-case coverage.']),
        }))
      : [];

    return {
      overallScore,
      skillsDistribution: {
        technical: clampScore(dist.technical, overallScore),
        communication: clampScore(dist.communication, overallScore),
        leadership: clampScore(dist.leadership, Math.max(0, overallScore - 4)),
        systemDesign: clampScore(dist.systemDesign, overallScore),
      },
      coreStrengths: cleanTextList(data.coreStrengths, 4, [
        `Demonstrated familiarity with core ${this.roleTitle} concepts.`,
      ]),
      areasForImprovement: cleanTextList(data.areasForImprovement, 4, [
        'Incorporate quantitative metrics and explicit trade-off analysis into answers.',
      ]),
      feedbackSummary:
        typeof data.feedbackSummary === 'string' && data.feedbackSummary.trim()
          ? data.feedbackSummary.trim()
          : `${this.candidateName} completed the ${this.roleTitle} mock interview with solid foundational knowledge and clear room to sharpen structured trade-offs and measurable examples.`,
      improvementSuggestions:
        suggestions.length > 0
          ? suggestions
          : [
              {
                title: 'Strengthen Trade-Off & Metric Framing',
                description: `Pair ${this.jdSkills.slice(0, 2).join(' and ') || 'technical'} decisions with latency, reliability, or business metrics.`,
                priority: 'High',
              },
            ],
      estimatedScoreGain: Math.max(3, Math.min(20, Number(data.estimatedScoreGain) || 10)),
      questionEvaluations,
      source,
    };
  }

  buildFallbackSessionEvaluation(qaPairs) {
    const evaluations = qaPairs.map((pair, idx) => {
      const question = pair.question || pair;
      const answer = pair.answer || '';
      const evalResult = this.buildFallbackAnswerEvaluation(question, answer);
      return {
        questionId: question?.id ?? idx + 1,
        topic: question?.topic || question?.category || `Question ${idx + 1}`,
        score: evalResult.score,
        strengths: evalResult.strengths,
        areasToImprove: evalResult.areasToImprove,
        rubric: evalResult.rubric,
      };
    });

    const overallScore =
      evaluations.length > 0
        ? clampScore(evaluations.reduce((sum, e) => sum + e.score, 0) / evaluations.length, 70)
        : 65;

    const avgRubric = (key, offset = 0) =>
      evaluations.length > 0
        ? clampScore(
            evaluations.reduce((sum, e) => sum + (e.rubric?.[key] ?? overallScore), 0) /
              evaluations.length +
              offset,
            overallScore
          )
        : clampScore(overallScore + offset);

    return {
      overallScore,
      skillsDistribution: {
        technical: avgRubric('technicalDepth'),
        communication: avgRubric('communicationClarity'),
        leadership: avgRubric('problemSolving', -3),
        systemDesign: avgRubric('jdAlignment'),
      },
      coreStrengths: [
        ...new Set(evaluations.flatMap((e) => e.strengths).filter(Boolean)),
      ].slice(0, 4),
      areasForImprovement: [
        ...new Set(evaluations.flatMap((e) => e.areasToImprove).filter(Boolean)),
      ].slice(0, 4),
      feedbackSummary: `${this.candidateName} completed ${evaluations.length} questions for the ${this.roleTitle} mock interview with an overall score of ${overallScore}/100. Focusing on structured STAR storytelling, concrete metrics, and architectural trade-offs will elevate performance further.`,
      improvementSuggestions: [
        {
          title: `Deepen ${this.jdSkills[0] || 'Core Competency'} Trade-Offs`,
          description: 'Compare alternatives explicitly and explain failure modes under production load.',
          priority: 'High',
        },
        {
          title: 'Quantify Outcomes in Behavioral Stories',
          description: 'Use the STAR format and close each story with measurable impact.',
          priority: 'Medium',
        },
      ],
      estimatedScoreGain: overallScore >= 85 ? 6 : 12,
      questionEvaluations: evaluations.map(({ rubric, ...rest }) => rest),
    };
  }
}

/**
 * Factory helper to instantiate a configured MockInterviewAgent.
 * @param {object} context
 * @returns {MockInterviewAgent}
 */
const createMockInterviewAgent = (context = {}) => new MockInterviewAgent(context);

/**
 * Generates tailored questions from a Job Description/role context and returns
 * a ready-to-run MockInterviewAgent pre-loaded with those questions and JD analysis.
 * @param {object} data
 * @returns {Promise<object>}
 */
const createAgentFromJobDescription = async (data = {}) => {
  const { generateQuestionsFromJobDescription } = require('./mockInterviewQuestionGeneratorService');
  const result = await generateQuestionsFromJobDescription(data);

  const agent = createMockInterviewAgent({
    candidateName: data.candidateName,
    roleProfile: result.roleProfile,
    roleTitle: result.roleProfile?.title || result.analysis?.detectedRole,
    jobDescription: data.jobDescription || data.description || data.content || '',
    jdAnalysis: result.analysis,
    questions: result.questions,
    interviewMode: data.interviewMode,
    focusType: result.parameters?.focusType,
    difficulty: result.parameters?.difficulty,
    persona: data.persona,
    interviewerName: data.interviewerName,
  });

  return {
    agent,
    ...result,
  };
};

const regenerateMockInterviewQuestionWithAgent = async (context = {}, params = {}) =>
  createMockInterviewAgent(context).regenerateQuestion(params);

const startMockInterviewAgentSession = async (context = {}, params = {}) =>
  createMockInterviewAgent(context).startSession(params);

const respondWithMockInterviewAgent = async (context = {}, params = {}) =>
  createMockInterviewAgent(context).respondToCandidate(params);

const getMockInterviewAgentHint = async (context = {}, params = {}) =>
  createMockInterviewAgent(context).provideHint(params);

const evaluateMockInterviewAnswer = async (context = {}, params = {}) =>
  createMockInterviewAgent(context).evaluateAnswer(params);

const evaluateMockInterviewSession = async (context = {}, params = {}) =>
  createMockInterviewAgent(context).evaluateSession(params);

module.exports = {
  MockInterviewAgent,
  createMockInterviewAgent,
  createAgentFromJobDescription,
  regenerateMockInterviewQuestionWithAgent,
  startMockInterviewAgentSession,
  respondWithMockInterviewAgent,
  getMockInterviewAgentHint,
  evaluateMockInterviewAnswer,
  evaluateMockInterviewSession,
  getAgentPromptConfig: getPromptConfiguration,
};

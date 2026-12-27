const mockGenerateContent = jest.fn();
jest.mock("@google/genai", () => ({
  GoogleGenAI: jest.fn().mockImplementation(() => ({
    models: { generateContent: mockGenerateContent },
  })),
}));

const { generateCVInsights, chatWithCVAssistant, compareCvToJob } = require("../../services/geminiService");

describe("generateCVInsights", () => {
  const originalKey = process.env.GEMINI_API_KEY;
  const input = { structured: { skills: ["React"] }, text: "Experience with React" };

  afterAll(() => {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  });

  test("fails explicitly when the AI service is not configured", async () => {
    delete process.env.GEMINI_API_KEY;
    await expect(generateCVInsights(input)).rejects.toMatchObject({ status: 503 });
    await expect(compareCvToJob(input)).rejects.toMatchObject({ status: 503 });
  });

  test("sends prepared data and does not return scores or ungrounded missing keywords", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        strengths: ["React experience"],
        weaknesses: [],
        suggestions: [{ text: "Add project outcomes" }],
        presentKeywords: ["React"],
        missingKeywords: ["Docker"],
        atsScore: 82,
      }),
    });
    const result = await generateCVInsights(input);
    expect(result).toEqual({
      strengths: ["React experience"],
      weaknesses: [],
      suggestions: [{ text: "Add project outcomes" }],
      presentKeywords: ["React"],
      missingKeywords: [],
    });
    expect(mockGenerateContent.mock.calls[0][0].contents).toContain(JSON.stringify(input));
  });

  test("rejects malformed AI results rather than returning generic claims", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    mockGenerateContent.mockResolvedValueOnce({ text: JSON.stringify({ strengths: "not an array" }) });
    await expect(generateCVInsights(input)).rejects.toThrow("AI service returned invalid CV insights.");
  });

  test("validates job comparison results and labels missing CV evidence honestly", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    mockGenerateContent.mockResolvedValueOnce({ text: JSON.stringify({ requirements: [
      { requirement: "React", evidence: "React project", status: "matched" },
      { requirement: "AWS", evidence: "Candidate lacks AWS", status: "not_found" },
    ] }) });
    const result = await compareCvToJob({ cv: input, job: { skills: ["React", "AWS"] } });
    expect(result.requirements[1].evidence).toBe("Not found in CV");
    mockGenerateContent.mockResolvedValueOnce({ text: JSON.stringify({ requirements: [{ status: "unknown" }] }) });
    await expect(compareCvToJob(input)).rejects.toThrow("AI service returned an invalid job comparison.");
  });

  test("chat sends prepared data and requires evidence without inventing numbers", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    const chatInput = { ...input, chat: { message: "Improve my summary", history: [] } };
    mockGenerateContent.mockResolvedValueOnce({ text: "Highlight your React work." });
    await expect(chatWithCVAssistant(chatInput)).resolves.toBe("Highlight your React work.");
    const prompt = mockGenerateContent.mock.calls[0][0].contents;
    expect(prompt).toContain(JSON.stringify(chatInput));
    expect(prompt).toContain("Do not invent");
    expect(prompt).toContain("Do not analyze the entire CV unless asked.");
  });

  test.each([
    ["insights", "generateCVInsights", { text: JSON.stringify({ strengths: [], weaknesses: [], suggestions: [], presentKeywords: [] }) }],
    ["chat", "chatWithCVAssistant", { text: "Highlight your React work." }],
  ])("%s tries Flash Lite first and falls back to Flash", async (_, method, response) => {
    const originalModel = process.env.GEMINI_MODEL;
    delete process.env.GEMINI_MODEL;
    let generate;
    try {
      jest.isolateModules(() => {
        generate = require("../../services/geminiService")[method];
      });
    } finally {
      if (originalModel === undefined) delete process.env.GEMINI_MODEL;
      else process.env.GEMINI_MODEL = originalModel;
    }
    process.env.GEMINI_API_KEY = "test-key";
    mockGenerateContent.mockRejectedValueOnce(Object.assign(new Error("Rate limited"), { status: 429 }));
    mockGenerateContent.mockResolvedValueOnce(response);
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await generate(input);
      expect(mockGenerateContent.mock.calls.map(([options]) => options.model)).toEqual([
        "gemini-3.1-flash-lite",
        "gemini-3.8-flash",
      ]);
    } finally {
      warn.mockRestore();
      mockGenerateContent.mockReset();
    }
  });

  test("chat fails rather than producing a generic reply without an AI service", async () => {
    delete process.env.GEMINI_API_KEY;
    await expect(chatWithCVAssistant(input)).rejects.toMatchObject({ status: 503 });
  });

  test("chat rejects an empty Gemini reply", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    mockGenerateContent.mockResolvedValueOnce({ text: "" });
    await expect(chatWithCVAssistant(input)).rejects.toMatchObject({ status: 502 });
  });

  test("stops model fallback when a chat request is cancelled", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    const controller = new AbortController();
    const error = new Error("Chat timed out");
    mockGenerateContent.mockImplementationOnce(async ({ config }) => {
      expect(config.abortSignal).toBe(controller.signal);
      controller.abort(error);
      throw error;
    });
    await expect(chatWithCVAssistant(input, controller.signal)).rejects.toBe(error);
    expect(mockGenerateContent).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["insights", generateCVInsights],
    ["chat", chatWithCVAssistant],
  ])("%s reports Gemini authentication failures as service errors, not session errors", async (_, generate) => {
    process.env.GEMINI_API_KEY = "test-key";
    mockGenerateContent.mockRejectedValue(Object.assign(new Error("Provider authentication failed"), { status: 401 }));
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await expect(generate(input)).rejects.toMatchObject({
        status: 503,
        message: "The AI service is unavailable. Please try again later.",
      });
    } finally {
      warn.mockRestore();
      mockGenerateContent.mockReset();
    }
  });

  test("logs a safe category for a leaked Gemini key without logging the provider error", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    mockGenerateContent.mockRejectedValue(Object.assign(new Error("Your API key was reported as leaked. private-detail"), { status: 403 }));
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await expect(chatWithCVAssistant(input)).rejects.toMatchObject({ status: 503 });
      expect(warn).toHaveBeenCalledWith("Gemini model request failed (status 403): key reported leaked.");
      expect(JSON.stringify(warn.mock.calls)).not.toContain("private-detail");
    } finally {
      warn.mockRestore();
      mockGenerateContent.mockReset();
    }
  });

  test("distinguishes free tier verification from billing", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    mockGenerateContent.mockRejectedValue(Object.assign(new Error("FREE_TIER_VERIFICATION_REQUIRED: verify the project or set up billing"), { status: 403 }));
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await expect(chatWithCVAssistant(input)).rejects.toMatchObject({ status: 503 });
      expect(warn).toHaveBeenCalledWith("Gemini model request failed (status 403): verification required.");
    } finally {
      warn.mockRestore();
      mockGenerateContent.mockReset();
    }
  });
});

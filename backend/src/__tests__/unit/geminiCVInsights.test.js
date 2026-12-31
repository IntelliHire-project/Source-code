// Use sample Gemini responses so tests do not call the external AI service.
const mockGenerateContent = jest.fn();
jest.mock("@google/genai", () => ({
  GoogleGenAI: jest.fn().mockImplementation(() => ({
    models: { generateContent: mockGenerateContent },
  })),
}));

const { generateCVInsights, chatWithCVAssistant } = require("../../services/geminiService");

describe("CV Gemini service", () => {
  const originalKey = process.env.GEMINI_API_KEY;
  const input = { structured: { skills: ["React"] }, text: "Experience with React" };

  afterAll(() => {
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
  });

  test("fails explicitly when the AI service is not configured", async () => {
    delete process.env.GEMINI_API_KEY;
    await expect(generateCVInsights(input)).rejects.toMatchObject({ status: 503 });
  });

  test("returns only weaknesses and actionable suggestions", async () => {
    // Extra fields from the model must not appear in the insights response.
    process.env.GEMINI_API_KEY = "test-key";
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        strengths: ["React experience"],
        weaknesses: ["Missing outcomes"],
        suggestions: [{ text: "Add project outcomes" }],
        presentKeywords: ["React"],
        missingKeywords: ["Docker"],
        atsScore: 82,
      }),
    });
    const result = await generateCVInsights(input);
    expect(result).toEqual({
      weaknesses: ["Missing outcomes"],
      suggestions: [{ text: "Add project outcomes" }],
    });
    expect(mockGenerateContent.mock.calls[0][0].contents).toContain(JSON.stringify(input));
  });

  test("accepts fenced JSON and limits each list to five items", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    const items = ["1", "2", "3", "4", "5", "6"];
    mockGenerateContent.mockResolvedValueOnce({
      text: `\`\`\`json\n${JSON.stringify({
        weaknesses: items,
        suggestions: items.map((text) => ({ text, link: "Learn More" })),
      })}\n\`\`\``,
    });
    const result = await generateCVInsights(input);
    expect(result.weaknesses).toEqual(items.slice(0, 5));
    expect(result.suggestions).toEqual(items.slice(0, 5).map((text) => ({ text })));
  });

  // Invalid model responses should fail rather than produce generic insights.
  test.each([
    { weaknesses: "not an array", suggestions: [] },
    { weaknesses: [], suggestions: [{ text: 42 }] },
    null,
  ])("rejects malformed AI results rather than returning generic claims", async (result) => {
    process.env.GEMINI_API_KEY = "test-key";
    mockGenerateContent.mockResolvedValueOnce({ text: JSON.stringify(result) });
    await expect(generateCVInsights(input)).rejects.toThrow("AI service returned invalid CV insights.");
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

  // Both analysis and chat use the same model fallback order.
  test.each([
    ["insights", "generateCVInsights", { text: JSON.stringify({ weaknesses: [], suggestions: [] }) }],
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

  // Provider authentication failures must not be reported as user session failures.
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
    // Provider error details may contain sensitive information and must not be logged.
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

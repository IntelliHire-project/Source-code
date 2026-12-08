const { buildCVInsightsInput } = require("../../services/cvInsightsInput");

describe("buildCVInsightsInput", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  test("uses NLP output and redacts known contact details from structured fields and text", async () => {
    const text = "Jane Doe\njane@example.com\n+1 415-555-1234\nSoftware engineer using React.";
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        name: "Jane Doe",
        email: "jane@example.com",
        phone: "+1 415-555-1234",
        headline: "Software engineer",
        skills: ["React"],
        experience: [{ title: "Engineer", company: "Example Corp", description: "Contact jane@example.com" }],
        education: [],
      }),
    });

    const input = await buildCVInsightsInput(text, { name: "Jane Doe" });

    expect(global.fetch).toHaveBeenCalledWith(
      expect.stringContaining("/extract"),
      expect.objectContaining({ body: JSON.stringify({ text }) })
    );
    expect(input.structured.skills).toEqual(["React"]);
    expect(input.structured.experience[0].company).toBe("Example Corp");
    const serialized = JSON.stringify(input);
    expect(serialized).not.toContain("Jane Doe");
    expect(serialized).not.toContain("jane@example.com");
    expect(serialized).not.toContain("415-555-1234");
    expect(serialized).not.toContain('"email"');
  });

  test("does not call NLP for an unreadable CV", async () => {
    global.fetch = jest.fn();
    await expect(buildCVInsightsInput("", {})).rejects.toMatchObject({ status: 422 });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test("reports an unavailable NLP service rather than generating generic insights", async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false });
    await expect(buildCVInsightsInput("A readable resume containing enough text.", {}))
      .rejects.toMatchObject({ status: 503 });
  });

  test("passes the chat cancellation signal to the NLP request", async () => {
    const controller = new AbortController();
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ skills: [], experience: [], education: [] }),
    });
    await buildCVInsightsInput("A readable resume containing enough text.", {}, null, controller.signal);
    expect(global.fetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ signal: controller.signal })
    );
  });

  test("redacts known identifiers from the question and chat history", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ name: "Jane Doe", skills: ["React"], experience: [], education: [] }),
    });
    const input = await buildCVInsightsInput(
      "Jane Doe is a React developer with experience from 2018 - 2021.",
      { name: "Jane Doe" },
      {
        message: "Rewrite Jane Doe's summary. Email me at jane@example.com",
        history: [{ role: "user", text: "My name is Jane Doe." }],
      }
    );
    expect(JSON.stringify(input)).not.toContain("Jane Doe");
    expect(JSON.stringify(input)).not.toContain("jane@example.com");
    expect(input.chat.history[0].role).toBe("user");
    expect(input.structured.skills).toEqual(["React"]);
    expect(input.text).toContain("2018 - 2021");
  });
});

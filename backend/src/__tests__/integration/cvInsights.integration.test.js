process.env.JWT_SECRET = "cv-insights-integration-test-secret";
process.env.GEMINI_API_KEY = "test-key";

// Only the database and external services are replaced. Routes, authentication,
// controllers, CV preparation, Gemini validation and error handling are real.
jest.mock("../../models/candidateModel");
jest.mock("@google/genai", () => {
  const generateContent = jest.fn();
  // A plain class keeps the client intact when the mocks are reset between tests.
  return {
    GoogleGenAI: class {
      models = { generateContent };
    },
    generateContent,
  };
});

const request = require("supertest");
const app = require("../../app");
const candidateModel = require("../../models/candidateModel");
const { generateContent } = require("@google/genai");
const { signToken } = require("../../services/tokenService");

const authorization = `Bearer ${signToken({ id: 12, role: "candidate" })}`;
const insightsEndpoint = "/auth/candidate/cvs/5/insights";
const chatEndpoint = "/auth/candidate/cvs/5/chat";
const skillsEndpoint = "/auth/candidate/cvs/active/skills";
const rawText = "Jane Doe, jane@example.com. Software engineer building React applications.";
const insightsReply = { text: JSON.stringify({ weaknesses: ["No summary"], suggestions: [{ text: "Add a summary" }] }) };
const originalFetch = global.fetch;
let cv;
let log;
let warn;

const send = (method, url) => request(app)[method](url).set("Authorization", authorization);

beforeEach(() => {
  jest.resetAllMocks();
  cv = { id: 5, cv_name: "Resume.pdf", cv_url: "cv-url", raw_text: rawText, insights: null, skills_cache: null };
  candidateModel.findCandidateByUserId.mockImplementation(async () => (
    { id: 2, name: "Jane Doe", email: "jane@example.com", activeCv: cv }
  ));
  candidateModel.findCVById.mockImplementation(async (id, candidateId) => (id === 5 && candidateId === 2 ? cv : null));
  candidateModel.updateCVInsights.mockImplementation(async (id, candidateId, insights) => {
    cv.insights = insights;
  });
  candidateModel.findActiveCVSkillsCache.mockImplementation(async () => ({ skills_cache: cv.skills_cache }));
  candidateModel.saveActiveCVSkillsCache.mockImplementation(async (id, candidateId, url, text, cache) => {
    cv.skills_cache = cache;
    return { id };
  });
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ name: "Jane Doe", skills: ["React"], experience: [], education: [] }),
  });
  log = jest.spyOn(console, "error").mockImplementation(() => {});
  warn = jest.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  global.fetch = originalFetch;
  log.mockRestore();
  warn.mockRestore();
});

test("generates insights from redacted CV data and serves the next request from the cache", async () => {
  generateContent.mockResolvedValue(insightsReply);
  const first = await send("get", insightsEndpoint);
  const second = await send("get", insightsEndpoint);

  expect(first.status).toBe(200);
  expect(first.body.cached).toBe(false);
  expect(first.body.insights.weaknesses).toEqual(["No summary"]);
  expect(second.body).toMatchObject({ cached: true, insights: first.body.insights });
  expect(generateContent).toHaveBeenCalledTimes(1);
  const prompt = generateContent.mock.calls[0][0].contents;
  expect(prompt).toContain("React");
  expect(prompt).not.toMatch(/Jane Doe|jane@example\.com/);

  await send("get", `${insightsEndpoint}?refresh=true`);
  expect(generateContent).toHaveBeenCalledTimes(2);
});

test("sends a redacted question and history to Gemini and returns its reply", async () => {
  generateContent.mockResolvedValue({ text: " Add project outcomes. " });
  const response = await send("post", chatEndpoint)
    .send({ message: "Improve Jane Doe's CV", history: [{ role: "user", text: "Mail jane@example.com" }] });

  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ reply: "Add project outcomes.", cvId: 5 });
  expect(generateContent.mock.calls[0][0].contents).not.toMatch(/Jane Doe|jane@example\.com/);
});

test("does not give access to a CV the candidate does not own", async () => {
  expect((await send("get", "/auth/candidate/cvs/99/insights")).status).toBe(404);
  expect((await send("post", "/auth/candidate/cvs/99/chat").send({ message: "Hello" })).status).toBe(404);
  expect(global.fetch).not.toHaveBeenCalled();
  expect(generateContent).not.toHaveBeenCalled();
});

test("returns 503 without calling Gemini when the NLP service is down", async () => {
  global.fetch.mockResolvedValue({ ok: false });
  const response = await send("get", insightsEndpoint);
  expect(response.status).toBe(503);
  expect(response.body.working).toBe(false);
  expect(generateContent).not.toHaveBeenCalled();
  expect(candidateModel.updateCVInsights).not.toHaveBeenCalled();
});

test("does not cache an invalid Gemini response", async () => {
  generateContent.mockResolvedValue({ text: JSON.stringify({ weaknesses: "none" }) });
  const response = await send("get", insightsEndpoint);
  expect(response.status).toBe(500);
  expect(candidateModel.updateCVInsights).not.toHaveBeenCalled();
});

test("reports a Gemini credential failure as a service error, not an expired session", async () => {
  generateContent.mockRejectedValue(Object.assign(new Error("Bad key"), { status: 401 }));
  const response = await send("post", chatEndpoint).send({ message: "Hello" });
  expect(response.status).toBe(503);
});

test("extracts the active CV's skills once through the NLP service and then uses the cache", async () => {
  const first = await send("get", skillsEndpoint);
  const second = await send("get", skillsEndpoint);
  expect(first.body).toMatchObject({ activeCV: { id: 5, name: "Resume.pdf" }, skills: ["React"] });
  expect(second.body.skills).toEqual(["React"]);
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(generateContent).not.toHaveBeenCalled();
});

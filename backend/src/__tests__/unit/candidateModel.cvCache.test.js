jest.mock("../../config/db", () => ({ query: jest.fn() }));

const db = require("../../config/db");
const {
  updateCV,
  updateCVRawText,
  findActiveCVSkillsCache,
  saveActiveCVSkillsCache,
} = require("../../models/candidateModel");

// These queries keep cached results tied to the CV they were generated from.
describe("candidateModel CV caches", () => {
  const lastQuery = () => {
    const [sql, params] = db.query.mock.calls[0];
    return { sql: sql.replace(/\s+/g, " "), params };
  };

  beforeEach(() => db.query.mockReset());

  test("replaces the CV text and clears both caches in a single owned update", async () => {
    db.query.mockResolvedValue({ rows: [{ id: 5 }] });
    await expect(updateCV(2, 5, "New.pdf", "new-url", "public-id", "10 KB", "New text")).resolves.toEqual({ id: 5 });
    const { sql, params } = lastQuery();
    expect(db.query).toHaveBeenCalledTimes(1);
    expect(sql).toContain("insights = NULL, skills_cache = NULL");
    expect(sql).toContain("WHERE id = $6 AND candidate_id = $7");
    expect(params).toEqual(["New.pdf", "new-url", "public-id", "10 KB", "New text", 5, 2]);
  });

  test("saves downloaded text only for the URL it came from, clearing skills if the text changed", async () => {
    db.query.mockResolvedValue({ rows: [] });
    await expect(updateCVRawText(5, 2, "Text", "old-url")).resolves.toBeNull();
    const { sql, params } = lastQuery();
    expect(sql).toContain("skills_cache = CASE WHEN raw_text IS DISTINCT FROM $1 THEN NULL ELSE skills_cache END");
    expect(sql).toContain("cv_url IS NOT DISTINCT FROM $4");
    expect(params).toEqual(["Text", 5, 2, "old-url"]);
  });

  test.each([
    ["reads", () => findActiveCVSkillsCache(5, 2, "url", null), [5, 2, "url", null]],
    [
      "writes",
      () => saveActiveCVSkillsCache(5, 2, "url", null, { version: 1, skills: ["React"] }),
      [5, 2, "url", null, JSON.stringify({ version: 1, skills: ["React"] })],
    ],
  ])("%s the skill cache only for the same owned, active CV", async (_, run, expected) => {
    db.query.mockResolvedValue({ rows: [] });
    await expect(run()).resolves.toBeNull();
    const { sql, params } = lastQuery();
    expect(sql).toContain("id = $1 AND candidate_id = $2 AND is_active = true");
    expect(sql).toContain("cv_url IS NOT DISTINCT FROM $3 AND raw_text IS NOT DISTINCT FROM $4");
    expect(params).toEqual(expected);
  });
});

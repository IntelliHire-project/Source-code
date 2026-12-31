jest.mock("../../models/candidateModel");
jest.mock("../../models/userModel");
jest.mock("../../services/nlpService");
jest.mock("../../services/cloudinaryService");
jest.mock("../../services/cvTextService");
jest.mock("../../utils/response");

const candidateModel = require("../../models/candidateModel");
const nlpService = require("../../services/nlpService");
const cloudinaryService = require("../../services/cloudinaryService");
const { extractTextFromBuffer } = require("../../services/cvTextService");
const { successResponse, errorResponse } = require("../../utils/response");
const { replaceCandidateCV } = require("../../controllers/cvController");

describe("replaceCandidateCV", () => {
  const file = { buffer: Buffer.from("PDF"), originalname: "New.pdf", size: 2048 };
  const req = { params: { id: "5" }, user: { id: 1 }, file };
  const res = {};
  const next = jest.fn();

  beforeEach(() => {
    jest.resetAllMocks();
    candidateModel.findCandidateByUserId.mockResolvedValue({ id: 2 });
    candidateModel.findCVById.mockResolvedValue({ id: 5, is_active: false, cv_public_id: "old-id" });
    candidateModel.updateCV.mockResolvedValue({ id: 5 });
    cloudinaryService.uploadBuffer.mockResolvedValue({ secure_url: "new-url", public_id: "new-id" });
    extractTextFromBuffer.mockResolvedValue("New CV text");
    nlpService.extractCVDataFromPdf.mockResolvedValue({ skills: ["React"] });
  });

  // The new text must be saved together with the URL so no stale cache survives.
  test("saves the new text with the replacement and leaves the profile alone for an inactive CV", async () => {
    await replaceCandidateCV(req, res, next);
    expect(candidateModel.updateCV).toHaveBeenCalledWith(2, 5, "New.pdf", "new-url", "new-id", "2 KB", "New CV text");
    expect(candidateModel.updateCandidateProfileData).not.toHaveBeenCalled();
    expect(cloudinaryService.deleteFile).toHaveBeenCalledWith("old-id");
    expect(successResponse).toHaveBeenCalledWith(res, expect.any(String), { cv: { id: 5 } });
    expect(next).not.toHaveBeenCalled();
  });

  test("syncs the candidate profile when the replaced CV is active", async () => {
    candidateModel.findCVById.mockResolvedValue({ id: 5, is_active: true });
    await replaceCandidateCV(req, res, next);
    expect(candidateModel.updateCandidateProfileData).toHaveBeenCalledWith(
      2, expect.objectContaining({ skills: ["React"] })
    );
  });

  test("keeps the old file and profile when the CV disappears before the update", async () => {
    candidateModel.findCVById.mockResolvedValue({ id: 5, is_active: true, cv_public_id: "old-id" });
    candidateModel.updateCV.mockResolvedValue(null);
    await replaceCandidateCV(req, res, next);
    expect(errorResponse).toHaveBeenCalledWith(res, "CV not found.", 404);
    expect(candidateModel.updateCandidateProfileData).not.toHaveBeenCalled();
    expect(cloudinaryService.deleteFile).not.toHaveBeenCalled();
    expect(successResponse).not.toHaveBeenCalled();
  });
});

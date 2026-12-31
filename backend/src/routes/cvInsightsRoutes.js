const express = require("express");
const authMiddleware = require("../middlewares/authMiddleware");
const { getCVInsights, chatWithCV } = require("../controllers/cvInsightsController");
const { getActiveCVSkills } = require("../controllers/cvJobComparisonController");

const router = express.Router();

// These endpoints require a signed-in user and operate on their CVs.
router.get("/candidate/cvs/:id/insights", authMiddleware, getCVInsights);
router.post("/candidate/cvs/:id/chat", authMiddleware, chatWithCV);
router.get("/candidate/cvs/active/skills", authMiddleware, getActiveCVSkills);

module.exports = router;

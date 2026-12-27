const express = require("express");
const authMiddleware = require("../middlewares/authMiddleware");
const { getCVInsights, chatWithCV } = require("../controllers/cvInsightsController");
const { compareJob } = require("../controllers/cvJobComparisonController");

const router = express.Router();

router.get("/candidate/cvs/:id/insights", authMiddleware, getCVInsights);
router.post("/candidate/cvs/:id/chat", authMiddleware, chatWithCV);
router.post("/candidate/cvs/:id/compare-job", authMiddleware, compareJob);

module.exports = router;

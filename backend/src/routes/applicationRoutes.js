const express = require('express');
const authMiddleware = require('../middlewares/authMiddleware');
const roleMiddleware = require('../middlewares/roleMiddleware');
const { getMyApplicationsHandler } = require('../controllers/applicationController');

const router = express.Router();

router.get('/my', authMiddleware, roleMiddleware('candidate'), getMyApplicationsHandler);

module.exports = router;

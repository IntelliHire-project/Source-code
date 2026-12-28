const express = require('express');
const authMiddleware = require('../middlewares/authMiddleware');
const roleMiddleware = require('../middlewares/roleMiddleware');
const { getMyApplicationsHandler, getMyApplicationHandler } = require('../controllers/applicationController');

const router = express.Router();

// Register the list before the parameter route so "my" is not treated as an application ID.
router.get('/my', authMiddleware, roleMiddleware('candidate'), getMyApplicationsHandler);
router.get('/:id', authMiddleware, roleMiddleware('candidate'), getMyApplicationHandler);

module.exports = router;

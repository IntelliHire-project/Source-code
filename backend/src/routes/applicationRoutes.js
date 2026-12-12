const express = require('express');
const authMiddleware = require('../middlewares/authMiddleware');
const roleMiddleware = require('../middlewares/roleMiddleware');
const {
  createApplicationHandler,
  getApplicationsHandler,
  getApplicationHandler,
} = require('../controllers/applicationController');

const router = express.Router();

router.use(authMiddleware, roleMiddleware('candidate'));
router.post('/', createApplicationHandler);
router.get('/', getApplicationsHandler);
router.get('/:id', getApplicationHandler);

module.exports = router;

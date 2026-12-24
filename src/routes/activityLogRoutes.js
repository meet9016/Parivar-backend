const express = require('express');
const router = express.Router();
const { getActivityLogs, renderActivityLogPage } = require('../controllers/activityLogController');

router.get('/', getActivityLogs);
router.get('/view', renderActivityLogPage);

module.exports = router;

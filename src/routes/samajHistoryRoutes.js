const express = require('express');
const samajHistoryController = require('../controllers/samajHistoryController');
const { protect, requirePermission } = require('../middleware/auth');
const { parseForm } = require('../middleware/upload');

const router = express.Router();

// Public / member accessible list and detail routes
router.get('/', samajHistoryController.getSamajHistoryList);
router.get('/:id', samajHistoryController.getSamajHistoryById);

// Admin CRUD routes
router.post('/', protect, requirePermission('samaj-history.add'), parseForm, samajHistoryController.saveSamajHistory);
router.put('/:id', protect, requirePermission('samaj-history.edit'), parseForm, samajHistoryController.saveSamajHistory);
router.delete('/:id', protect, requirePermission('samaj-history.delete'), samajHistoryController.deleteSamajHistory);

module.exports = router;

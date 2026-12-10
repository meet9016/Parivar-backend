const express = require('express');
const santController = require('../controllers/santController');
const { protect, requirePermission } = require('../middleware/auth');
const { parseForm } = require('../middleware/upload');

const router = express.Router();

// Public / member accessible list and detail routes
router.get('/', santController.getSantList);
router.get('/:id', santController.getSantById);

// Admin CRUD routes
router.post('/', protect, requirePermission('sant.add'), parseForm, santController.saveSant);
router.put('/:id', protect, requirePermission('sant.edit'), parseForm, santController.saveSant);
router.delete('/:id', protect, requirePermission('sant.delete'), santController.deleteSant);

module.exports = router;

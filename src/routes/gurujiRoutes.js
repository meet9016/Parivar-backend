const express = require('express');
const gurujiController = require('../controllers/gurujiController');
const { protect, requirePermission } = require('../middleware/auth');
const { parseForm } = require('../middleware/upload');

const router = express.Router();

// Public / member accessible list and detail routes
router.get('/', gurujiController.getGurujiList);
router.get('/:id', gurujiController.getGurujiById);

// Admin CRUD routes
router.post('/', protect, requirePermission('guruji.add'), parseForm, gurujiController.saveGuruji);
router.put('/:id', protect, requirePermission('guruji.edit'), parseForm, gurujiController.saveGuruji);
router.delete('/:id', protect, requirePermission('guruji.delete'), gurujiController.deleteGuruji);

module.exports = router;

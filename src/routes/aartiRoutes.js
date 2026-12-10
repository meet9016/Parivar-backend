const express = require('express');
const aartiController = require('../controllers/aartiController');
const { protect, requirePermission } = require('../middleware/auth');
const { parseForm } = require('../middleware/upload');

const router = express.Router();

// Public / member accessible list and detail routes
router.get('/', aartiController.getAartiList);
router.get('/:id', aartiController.getAartiById);

// Admin CRUD routes
router.post('/', protect, requirePermission('aarti.add'), parseForm, aartiController.saveAarti);
router.put('/:id', protect, requirePermission('aarti.edit'), parseForm, aartiController.saveAarti);
router.delete('/:id', protect, requirePermission('aarti.delete'), aartiController.deleteAarti);

module.exports = router;

const express = require('express');
const mandirController = require('../controllers/mandirController');
const { protect, requirePermission } = require('../middleware/auth');
const { parseForm } = require('../middleware/upload');

const router = express.Router();

// Public / member accessible list and detail routes
router.get('/', mandirController.getMandirList);
router.get('/:id', mandirController.getMandirById);

// Admin CRUD routes
router.post('/', protect, requirePermission('mandir.add'), parseForm, mandirController.saveMandir);
router.put('/:id', protect, requirePermission('mandir.edit'), parseForm, mandirController.saveMandir);
router.delete('/:id', protect, requirePermission('mandir.delete'), mandirController.deleteMandir);

module.exports = router;

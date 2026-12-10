const express = require('express');
const lekhController = require('../controllers/lekhController');
const { protect, requirePermission } = require('../middleware/auth');
const { parseForm } = require('../middleware/upload');

const router = express.Router();

// Public / member accessible list and detail routes
router.get('/', lekhController.getLekhList);
router.get('/:id', lekhController.getLekhById);

// Admin CRUD routes
router.post('/', protect, requirePermission('lekh.add'), parseForm, lekhController.saveLekh);
router.put('/:id', protect, requirePermission('lekh.edit'), parseForm, lekhController.saveLekh);
router.delete('/:id', protect, requirePermission('lekh.delete'), lekhController.deleteLekh);

module.exports = router;

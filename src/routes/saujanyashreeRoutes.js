const express = require('express');
const saujanyashreeController = require('../controllers/saujanyashreeController');
const { protect, requirePermission } = require('../middleware/auth');
const { parseForm } = require('../middleware/upload');

const router = express.Router();

// Public / member accessible list and detail routes
router.get('/', saujanyashreeController.getSaujanyashreeList);
router.get('/:id', saujanyashreeController.getSaujanyashreeById);

// Admin CRUD routes (accessible to Theme Config editors and Saujanyashree permission holders)
router.post('/', protect, requirePermission(['settings.edit', 'saujanyashree.add']), parseForm, saujanyashreeController.saveSaujanyashree);
router.put('/:id', protect, requirePermission(['settings.edit', 'saujanyashree.edit']), parseForm, saujanyashreeController.saveSaujanyashree);
router.delete('/:id', protect, requirePermission(['settings.edit', 'saujanyashree.delete']), saujanyashreeController.deleteSaujanyashree);

module.exports = router;

const express = require('express');
const parcheController = require('../controllers/parcheController');
const { protect, requirePermission } = require('../middleware/auth');
const { parseForm } = require('../middleware/upload');

const router = express.Router();

// Public / member accessible list and detail routes
router.get('/', parcheController.getParcheList);
router.get('/:id', parcheController.getParcheById);

// Admin CRUD routes
router.post('/', protect, requirePermission('parche.add'), parseForm, parcheController.saveParche);
router.put('/:id', protect, requirePermission('parche.edit'), parseForm, parcheController.saveParche);
router.delete('/:id', protect, requirePermission('parche.delete'), parcheController.deleteParche);

module.exports = router;

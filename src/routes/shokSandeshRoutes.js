const express = require('express');
const shokSandeshController = require('../controllers/shokSandeshController');
const { protect, requirePermission } = require('../middleware/auth');
const { parseForm } = require('../middleware/upload');

const router = express.Router();

// Public / member accessible list and detail routes
router.get('/', shokSandeshController.getShokSandeshList);
router.get('/:id', shokSandeshController.getShokSandeshById);

// Admin CRUD routes
router.post('/', protect, requirePermission('shok-sandesh.add'), parseForm, shokSandeshController.saveShokSandesh);
router.put('/:id', protect, requirePermission('shok-sandesh.edit'), parseForm, shokSandeshController.saveShokSandesh);
router.delete('/:id', protect, requirePermission('shok-sandesh.delete'), shokSandeshController.deleteShokSandesh);

module.exports = router;

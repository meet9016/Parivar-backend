const express = require('express');
const shubhechhaSandeshController = require('../controllers/shubhechhaSandeshController');
const { protect, requirePermission } = require('../middleware/auth');
const { parseForm } = require('../middleware/upload');

const router = express.Router();

// Public / member accessible list and detail routes
router.get('/', shubhechhaSandeshController.getShubhechhaSandeshList);
router.get('/:id', shubhechhaSandeshController.getShubhechhaSandeshById);

// Admin CRUD routes
router.post('/', protect, requirePermission('shubhechha-sandesh.add'), parseForm, shubhechhaSandeshController.saveShubhechhaSandesh);
router.put('/:id', protect, requirePermission('shubhechha-sandesh.edit'), parseForm, shubhechhaSandeshController.saveShubhechhaSandesh);
router.delete('/:id', protect, requirePermission('shubhechha-sandesh.delete'), shubhechhaSandeshController.deleteShubhechhaSandesh);

module.exports = router;

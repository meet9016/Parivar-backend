const express = require('express');
const router = express.Router();
const trustController = require('../controllers/trustController');
const { protect, requirePermission } = require('../middleware/auth');
const { parseForm } = require('../middleware/upload');

// Public or member accessible routes (Mobile App & Web Display)
router.get('/profile', trustController.getTrustProfile);
router.get('/stats', trustController.getTrustStats);
router.get('/members', trustController.getTrustMembers);
router.get('/members/:id', trustController.getTrustMemberById);

// List all trusts
router.get('/list', trustController.getTrustsList);
router.get('/', trustController.getTrustsList);

// Admin routes for trust members
router.post('/members/bulk', protect, requirePermission(['committee.add', 'trust.add']), parseForm, trustController.saveTrustMember);
router.post('/members', protect, requirePermission(['committee.add', 'trust.add']), parseForm, trustController.saveTrustMember);
router.put('/members/:id', protect, requirePermission(['committee.edit', 'trust.edit']), parseForm, trustController.saveTrustMember);
router.delete('/members/:id', protect, requirePermission(['committee.delete', 'trust.delete']), trustController.deleteTrustMember);

// Admin routes for trusts (Multiple Trust support)
router.post('/profile', protect, requirePermission(['committee.add', 'trust.add']), parseForm, trustController.createTrust);
router.put('/profile/:id', protect, requirePermission(['committee.edit', 'trust.edit']), parseForm, trustController.saveTrustProfile);

router.post('/', protect, requirePermission(['committee.add', 'trust.add']), parseForm, trustController.createTrust);
router.get('/:id', trustController.getTrustById);
router.put('/:id', protect, requirePermission(['committee.edit', 'trust.edit']), parseForm, trustController.saveTrustProfile);
router.delete('/:id', protect, requirePermission(['committee.delete', 'trust.delete']), trustController.deleteTrust);

module.exports = router;

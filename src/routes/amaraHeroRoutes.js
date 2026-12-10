const express = require('express');
const amaraHeroController = require('../controllers/amaraHeroController');
const { protect, requirePermission } = require('../middleware/auth');
const { parseForm } = require('../middleware/upload');

const router = express.Router();

// Public / member accessible list and detail routes
router.get('/', amaraHeroController.getAmaraHeroList);
router.get('/:id', amaraHeroController.getAmaraHeroById);

// Admin CRUD routes
router.post('/', protect, requirePermission('amara-hero.add'), parseForm, amaraHeroController.saveAmaraHero);
router.put('/:id', protect, requirePermission('amara-hero.edit'), parseForm, amaraHeroController.saveAmaraHero);
router.delete('/:id', protect, requirePermission('amara-hero.delete'), amaraHeroController.deleteAmaraHero);

module.exports = router;

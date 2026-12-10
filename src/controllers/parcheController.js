const Parche = require('../models/parcheModel');
const createApplicationContentController = require('./applicationContentFactory');

const {
  getList: getParcheList,
  getById: getParcheById,
  save: saveParche,
  remove: deleteParche
} = createApplicationContentController(Parche, 'Parche');

module.exports = {
  getParcheList,
  getParcheById,
  saveParche,
  deleteParche
};

const Aarti = require('../models/aartiModel');
const createApplicationContentController = require('./applicationContentFactory');

const {
  getList: getAartiList,
  getById: getAartiById,
  save: saveAarti,
  remove: deleteAarti
} = createApplicationContentController(Aarti, 'Aarti');

module.exports = {
  getAartiList,
  getAartiById,
  saveAarti,
  deleteAarti
};

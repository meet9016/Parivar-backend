const Guruji = require('../models/gurujiModel');
const createApplicationContentController = require('./applicationContentFactory');

const {
  getList: getGurujiList,
  getById: getGurujiById,
  save: saveGuruji,
  remove: deleteGuruji
} = createApplicationContentController(Guruji, 'Guruji');

module.exports = {
  getGurujiList,
  getGurujiById,
  saveGuruji,
  deleteGuruji
};

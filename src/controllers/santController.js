const Sant = require('../models/santModel');
const createApplicationContentController = require('./applicationContentFactory');

const {
  getList: getSantList,
  getById: getSantById,
  save: saveSant,
  remove: deleteSant
} = createApplicationContentController(Sant, 'Sant');

module.exports = {
  getSantList,
  getSantById,
  saveSant,
  deleteSant
};

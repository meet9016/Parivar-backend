const ShubhechhaSandesh = require('../models/shubhechhaSandeshModel');
const createApplicationContentController = require('./applicationContentFactory');

const {
  getList: getShubhechhaSandeshList,
  getById: getShubhechhaSandeshById,
  save: saveShubhechhaSandesh,
  remove: deleteShubhechhaSandesh
} = createApplicationContentController(ShubhechhaSandesh, 'Shubhechha Sandesh');

module.exports = {
  getShubhechhaSandeshList,
  getShubhechhaSandeshById,
  saveShubhechhaSandesh,
  deleteShubhechhaSandesh
};

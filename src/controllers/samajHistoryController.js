const SamajHistory = require('../models/samajHistoryModel');
const createApplicationContentController = require('./applicationContentFactory');

const {
  getList: getSamajHistoryList,
  getById: getSamajHistoryById,
  save: saveSamajHistory,
  remove: deleteSamajHistory
} = createApplicationContentController(SamajHistory, 'Samaj / History');

module.exports = {
  getSamajHistoryList,
  getSamajHistoryById,
  saveSamajHistory,
  deleteSamajHistory
};

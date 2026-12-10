const ShokSandesh = require('../models/shokSandeshModel');
const createApplicationContentController = require('./applicationContentFactory');

const {
  getList: getShokSandeshList,
  getById: getShokSandeshById,
  save: saveShokSandesh,
  remove: deleteShokSandesh
} = createApplicationContentController(ShokSandesh, 'Shok Sandesh');

module.exports = {
  getShokSandeshList,
  getShokSandeshById,
  saveShokSandesh,
  deleteShokSandesh
};

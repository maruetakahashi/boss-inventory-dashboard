"use strict";
// Vercel Function: GET /api/inventory
// 処理は lib/core.js（server.js と同じ処理）。
const core = require("../lib/core");

module.exports = core.withErrorHandling(async (req, res) => {
  await core.handleInventory(req, res);
});

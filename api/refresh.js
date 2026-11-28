"use strict";
// Vercel Function: POST /api/refresh
// 処理は lib/core.js（server.js と同じ処理）。
const core = require("../lib/core");

module.exports = core.withErrorHandling(async (req, res) => {
  if (req.method !== "POST") {
    res.writeHead(405, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: "POSTで呼び出してください。" }));
    return;
  }
  await core.handleRefresh(req, res);
});

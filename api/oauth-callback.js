"use strict";
// Vercel Function: GET /oauth/callback
// vercel.json の rewrite で /oauth/callback → /api/oauth-callback に振り分ける。
// RedirectURL（ハングリードへの申請に書くURL）は /oauth/callback のまま変わらない。
// 処理は lib/core.js（server.js と同じ処理）。
const core = require("../lib/core");

module.exports = core.withErrorHandling(async (req, res) => {
  await core.handleCallback(req, res);
});

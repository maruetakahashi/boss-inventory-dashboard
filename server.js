"use strict";
// BOSS在庫管理画面 v1（読み取り専用）
// サーバー本体（ローカル・Render用）。HTTPの受け口だけで、処理は lib/core.js に
// まとめてある（Vercel Functions の api/*.js と同じ処理を使う）。
// 依存パッケージなし（Node.js 標準ライブラリのみ）。理由はREADME参照。
//
// エンドポイント:
//   GET  /                  管理画面（public/index.html）
//   GET  /app.js, /style.css 管理画面の静的ファイル（Vercelは public/ をルート配信するため、
//                          index.html はこちらのパスで参照する。/public/* でも配信する）
//   GET  /api/status        動作モード（demo/live）と認証状態
//   GET  /api/inventory     在庫一覧（?search= / ?lowOnly=1 / ?threshold=5）
//   POST /api/refresh       BOSSから再取得（キャッシュを破棄）
//   GET  /api/auth/login    BOSSの認可画面へリダイレクト（認証情報設定後のみ）
//   GET  /oauth/callback    BOSSからの認可コードを受け取り、トークンと交換する
//
// 認証情報は環境変数からのみ読む（boss.js参照）。
// トークンは暗号化Cookieに保存する（lib/core.js参照）。サーバーの再起動では消えない。

const http = require("http");
const fs = require("fs");
const path = require("path");
const core = require("./lib/core");

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

function sendFile(res, filePath, contentType) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("見つかりませんでした");
      return;
    }
    res.writeHead(200, { "Content-Type": contentType });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const pathname = core.getPath(req);

    // --- 管理画面・静的ファイル ---
    if (pathname === "/" || pathname === "/index.html") {
      return sendFile(res, path.join(PUBLIC_DIR, "index.html"), CONTENT_TYPES[".html"]);
    }
    // Vercelと同じルート配信（/app.js, /style.css）。/public/* でも配信する。
    if (pathname === "/app.js" || pathname === "/style.css") {
      return sendFile(res, path.join(PUBLIC_DIR, pathname.slice(1)), CONTENT_TYPES[path.extname(pathname)]);
    }
    if (pathname.startsWith("/public/")) {
      const safe = path.normalize(pathname.replace(/^\/public\//, "")).replace(/^(\.\.(\/|\\|$))+/, "");
      const ext = path.extname(safe);
      return sendFile(res, path.join(PUBLIC_DIR, safe), CONTENT_TYPES[ext] || "application/octet-stream");
    }

    // --- API・OAuth（処理は lib/core.js） ---
    if (pathname === "/api/status" && req.method === "GET") {
      return core.handleStatus(req, res);
    }
    if (pathname === "/api/inventory" && req.method === "GET") {
      return core.handleInventory(req, res);
    }
    if (pathname === "/api/refresh" && req.method === "POST") {
      return core.handleRefresh(req, res);
    }
    if (pathname === "/api/auth/login" && req.method === "GET") {
      return core.handleLogin(req, res);
    }
    if (pathname === "/oauth/callback" && req.method === "GET") {
      return core.handleCallback(req, res);
    }

    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("見つかりませんでした");
  } catch (e) {
    console.error(e);
    const status = e.code === "NEED_AUTH" ? 401 : 500;
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify({ error: e.message, code: e.code || "ERROR" }));
  }
});

server.listen(PORT, () => {
  console.log(`BOSS在庫管理画面を起動しました: http://localhost:${PORT}`);
  console.log(`モード: ${core.isLiveConfigured() ? "live（BOSS連携）" : "demo（サンプルデータ）"}`);
});

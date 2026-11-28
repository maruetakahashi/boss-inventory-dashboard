"use strict";
// BOSS在庫管理画面 v1（読み取り専用）
// 依存パッケージなし（Node.js 標準ライブラリのみ）。理由はREADME参照。
//
// エンドポイント:
//   GET  /                  管理画面（public/index.html）
//   GET  /api/status        動作モード（demo/live）と認証状態
//   GET  /api/inventory     在庫一覧（?search= / ?lowOnly=1 / ?threshold=5）
//   POST /api/refresh       BOSSから再取得（キャッシュを破棄）
//   GET  /api/auth/login    BOSSの認可画面へリダイレクト（認証情報設定後のみ）
//   GET  /oauth/callback    BOSSからの認可コードを受け取り、トークンと交換する
//
// 認証情報は環境変数からのみ読む（boss.js参照）。

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const boss = require("./boss");
const { demoItems } = require("./demo-data");

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");
const LOW_STOCK_DEFAULT = parseInt(process.env.LOW_STOCK_THRESHOLD || "5", 10);
const CACHE_TTL_MS = 5 * 60 * 1000;

// 在庫のキャッシュ（BOSSへの呼び出しを5分間だけ使い回す）
let cache = { items: null, fetchedAt: 0 };

// OAuthのstate（CSRF対策）。発行から10分だけ有効。
const pendingStates = new Map();

function isLiveConfigured() {
  return boss.isConfigured();
}

async function loadItems() {
  if (!isLiveConfigured()) {
    return { mode: "demo", items: demoItems, fetchedAt: new Date().toISOString(), note: "デモデータ（BOSS未接続）" };
  }
  const now = Date.now();
  if (cache.items && now - cache.fetchedAt < CACHE_TTL_MS) {
    return { mode: "live", items: cache.items, fetchedAt: new Date(cache.fetchedAt).toISOString() };
  }
  const items = await boss.fetchInventory();
  cache = { items, fetchedAt: now };
  return { mode: "live", items, fetchedAt: new Date(now).toISOString() };
}

function applyFilters(items, query) {
  const search = (query.get("search") || "").trim().toLowerCase();
  const lowOnly = query.get("lowOnly") === "1" || query.get("lowOnly") === "true";
  const threshold = parseInt(query.get("threshold") || String(LOW_STOCK_DEFAULT), 10) || LOW_STOCK_DEFAULT;
  let out = items;
  if (search) {
    out = out.filter((it) => (it.skuCode || "").toLowerCase().includes(search));
  }
  if (lowOnly) {
    out = out.filter((it) => it.saleableCount !== null && it.saleableCount <= threshold);
  }
  return { items: out, threshold };
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(body);
}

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

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    const pathname = url.pathname;

    // --- 管理画面・静的ファイル ---
    if (pathname === "/" || pathname === "/index.html") {
      return sendFile(res, path.join(PUBLIC_DIR, "index.html"), CONTENT_TYPES[".html"]);
    }
    if (pathname.startsWith("/public/")) {
      const safe = path.normalize(pathname.replace(/^\/public\//, "")).replace(/^(\.\.(\/|\\|$))+/, "");
      const ext = path.extname(safe);
      return sendFile(res, path.join(PUBLIC_DIR, safe), CONTENT_TYPES[ext] || "application/octet-stream");
    }

    // --- ステータス ---
    if (pathname === "/api/status" && req.method === "GET") {
      return sendJson(res, 200, {
        mode: isLiveConfigured() ? "live" : "demo",
        configured: isLiveConfigured(),
        authenticated: isLiveConfigured() && boss.hasTokens(),
        lowStockDefault: LOW_STOCK_DEFAULT,
      });
    }

    // --- 在庫一覧 ---
    if (pathname === "/api/inventory" && req.method === "GET") {
      const data = await loadItems();
      const { items, threshold } = applyFilters(data.items, url.searchParams);
      return sendJson(res, 200, {
        mode: data.mode,
        fetchedAt: data.fetchedAt,
        note: data.note || null,
        total: data.items.length,
        count: items.length,
        threshold,
        items,
      });
    }

    // --- 再取得（キャッシュ破棄） ---
    if (pathname === "/api/refresh" && req.method === "POST") {
      cache = { items: null, fetchedAt: 0 };
      const data = await loadItems();
      const { items, threshold } = applyFilters(data.items, url.searchParams);
      return sendJson(res, 200, {
        mode: data.mode,
        fetchedAt: data.fetchedAt,
        note: data.note || null,
        total: data.items.length,
        count: items.length,
        threshold,
        items,
      });
    }

    // --- BOSS認証へ（認証情報設定後のみ） ---
    if (pathname === "/api/auth/login" && req.method === "GET") {
      if (!isLiveConfigured()) {
        return sendJson(res, 400, { error: "BOSSの認証情報（クライアントID・シークレット）が設定されていません。環境変数を設定してください。" });
      }
      const state = crypto.randomBytes(16).toString("hex");
      pendingStates.set(state, Date.now());
      return res.writeHead(302, { Location: boss.getAuthorizeUrl(state) }).end();
    }

    // --- OAuthコールバック ---
    if (pathname === "/oauth/callback" && req.method === "GET") {
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      const errParam = url.searchParams.get("error");
      if (errParam) {
        return res.writeHead(302, { Location: `/?auth=error&message=${encodeURIComponent("BOSSの認証が拒否されました: " + errParam)}` }).end();
      }
      const issuedAt = pendingStates.get(state);
      pendingStates.delete(state);
      if (!code || !issuedAt || Date.now() - issuedAt > 10 * 60 * 1000) {
        return res.writeHead(302, { Location: "/?auth=error&message=" + encodeURIComponent("認証の確認ができませんでした。もう一度お試しください。") }).end();
      }
      try {
        await boss.exchangeCode(code);
        cache = { items: null, fetchedAt: 0 };
        return res.writeHead(302, { Location: "/?auth=ok" }).end();
      } catch (e) {
        return res.writeHead(302, { Location: `/?auth=error&message=${encodeURIComponent(e.message)}` }).end();
      }
    }

    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("見つかりませんでした");
  } catch (e) {
    console.error(e);
    const status = e.code === "NEED_AUTH" ? 401 : 500;
    sendJson(res, status, { error: e.message, code: e.code || "ERROR" });
  }
});

server.listen(PORT, () => {
  console.log(`BOSS在庫管理画面を起動しました: http://localhost:${PORT}`);
  console.log(`モード: ${isLiveConfigured() ? "live（BOSS連携）" : "demo（サンプルデータ）"}`);
});

"use strict";
// BOSS在庫管理画面の共通ロジック。
// server.js（常駐サーバー）と Vercel Functions（api/*.js）の両方から使う。
//
//
// Vercel Functionsはサーバーレスで、呼び出しごとに別プロセスになる可能性があり、
// インスタンス間でメモリを共有しない。そのため次のものはサーバーのメモリに置かない：
// - OAuthのトークン（access_token / refresh_token）
// → AES-256-GCMで暗号化してブラウザのCookie（boss_tokens）に保存する。
// 暗号化の鍵は環境変数 BOSS_SESSION_SECRET から作る。Vercelでは必ず設定すること。
// 未設定の場合はプロセスごとにランダムな鍵を作るが、その場合はインスタンスを
// またぐと復号できず、liveモードの認証が維持できない（デモモードには影響しない）。
// - OAuthのstate（CSRF対策）
// → Cookie（boss_oauth_state）に保存し、コールバックで照合する。
// - 在庫のキャッシュ（5分間）
// → プロセス内のメモリに置く。常駐サーバーでは従来どおり効く。
// Vercelでは呼び出しごとに別プロセスになることがあるため、キャッシュが
// 効かない呼び出しがあり、その場合はBOSSへ取り直す（遅くなるだけで動く）。
//
// このファイルの関数は Node の http の req/res（IncomingMessage / ServerResponse）
// をそのまま受け取る。Vercel Functions の req/res も同じ形なので、
// api/*.js はここを呼ぶだけの薄いラッパーになっている。

const crypto = require("crypto");
const boss = require("../boss");
const { demoItems} = require("../demo-data");

const LOW_STOCK_DEFAULT = parseInt(process.env.LOW_STOCK_THRESHOLD || "5", 10);
const CACHE_TTL_MS = 5 * 60 * 1000;
const TOKEN_COOKIE = "boss_tokens";
const STATE_COOKIE = "boss_oauth_state";

// 在庫のキャッシュ（BOSSへの呼び出しを5分間だけ使い回す。プロセス内のみ有効）
let cache = { items: null, fetchedAt: 0};

// ---------- Cookieの暗号化（トークン保存用） ----------

let secretKey = null;
let secretWarned = false;

function getSecretKey() {
if (secretKey) return secretKey;
const s = process.env.BOSS_SESSION_SECRET;
if (s) {
// 任意の長さの文字列から32バイトの鍵を作る。
secretKey = crypto.createHash("sha256").update(s).digest();
} else {
if (!secretWarned) {
secretWarned = true;
console.warn(
"BOSS_SESSION_SECRET が設定されていません。プロセスごとにランダムな鍵を使うため、" +
"Vercelではliveモードの認証がインスタンスをまたいで維持できません。Vercelの環境変数に設定してください。"
);
}
secretKey = crypto.randomBytes(32);
}
return secretKey;
}

// AES-256-GCMで暗号化する。形式: base64url(iv 12B + authTag 16B + 暗号文)
function encryptJson(obj) {
const iv = crypto.randomBytes(12);
const cipher = crypto.createCipheriv("aes-256-gcm", getSecretKey(), iv);
const ct = Buffer.concat([cipher.update(JSON.stringify(obj), "utf8"), cipher.final()]);
const tag = cipher.getAuthTag();
return Buffer.concat([iv, tag, ct]).toString("base64url");
}

function decryptJson(str) {
const buf = Buffer.from(str, "base64url");
if (buf.length < 28) return null;
const iv = buf.subarray(0, 12);
const tag = buf.subarray(12, 28);
const ct = buf.subarray(28);
const decipher = crypto.createDecipheriv("aes-256-gcm", getSecretKey(), iv);
decipher.setAuthTag(tag);
const plain = Buffer.concat([decipher.update(ct), decipher.final()]);
return JSON.parse(plain.toString("utf8"));
}

// ---------- Cookieの読み書き ----------

function parseCookies(req) {
const out = {};
const header = req.headers && req.headers.cookie;
if (!header) return out;
for (const part of header.split(";")) {
const i = part.indexOf("=");
if (i < 0) continue;
try {
out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
} catch {
out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
}
}
return out;
}

function cookieAttrs(maxAgeSeconds) {
// Vercel（本番）では Secure を付ける。ローカル（http）では付けない。
const secure = process.env.NODE_ENV === "production"? "; Secure": "";
return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

function tokensCookie(tokens) {
// refresh_tokenは30日で切れるので、Cookieも30日で切れるようにする。
return `${TOKEN_COOKIE}=${encodeURIComponent(encryptJson(tokens))}; ${cookieAttrs(30 * 24 * 60 * 60)}`;
}

function clearTokensCookie() {
return `${TOKEN_COOKIE}=; ${cookieAttrs(0)}`;
}

function stateCookie(state) {
return `${STATE_COOKIE}=${state}; ${cookieAttrs(600)}`;
}

function clearStateCookie() {
return `${STATE_COOKIE}=; ${cookieAttrs(0)}`;
}

function readTokens(req) {
const raw = parseCookies(req)[TOKEN_COOKIE];
if (!raw) return null;
try {
const t = decryptJson(raw);
if (t && typeof t === "object" && (t.accessToken || t.refreshToken)) return t;
return null;
} catch {
return null;
}
}

// ---------- リクエストの解析・応答 ----------

function getQuery(req) {
try {
return new URL(req.url || "/", "http://localhost").searchParams;
} catch {
return new URLSearchParams();
}
}

function getPath(req) {
try {
return new URL(req.url || "/", "http://localhost").pathname;
} catch {
return "/";
}
}

function sendJson(res, status, obj, extraHeaders) {
const body = JSON.stringify(obj);
res.writeHead(status, { "Content-Type": "application/json; charset=utf-8",...(extraHeaders || {})});
res.end(body);
}

function redirect(res, location, cookies) {
const headers = { Location: location};
if (cookies && cookies.length) headers["Set-Cookie"] = cookies;
res.writeHead(302, headers);
res.end();
}

// ---------- 在庫の取得・絞り込み ----------

function isLiveConfigured() {
return boss.isConfigured();
}

async function loadItems(req) {
if (!isLiveConfigured()) {
return {
mode: "demo",
items: demoItems,
fetchedAt: new Date().toISOString(),
note: "デモデータ（BOSS未接続）",
setCookie: null,
};
}
const now = Date.now();
if (cache.items && now - cache.fetchedAt < CACHE_TTL_MS) {
return { mode: "live", items: cache.items, fetchedAt: new Date(cache.fetchedAt).toISOString(), setCookie: null};
}
const tokens = readTokens(req);
if (!tokens ||!tokens.refreshToken) {
const err = new Error("BOSSの認証がまだ完了していません。「BOSSと連携する」ボタンから認証してください。");
err.code = "NEED_AUTH";
throw err;
}
let result;
try {
result = await boss.fetchInventory(tokens);
} catch (e) {
// 認証が切れて復旧できない場合は、壊れたトークンのCookieを消す。
if (e.code === "NEED_AUTH" && e.tokens) e.setCookie = clearTokensCookie();
throw e;
}
cache = { items: result.items, fetchedAt: now};
// トークンが更新された（refreshされた）場合だけ、新しいCookieを返す。
const setCookie = result.tokens!== tokens? tokensCookie(result.tokens): null;
return { mode: "live", items: result.items, fetchedAt: new Date(now).toISOString(), setCookie};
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
out = out.filter((it) => it.saleableCount!== null && it.saleableCount <= threshold);
}
return { items: out, threshold};
}

function inventoryResponse(data, query) {
const { items, threshold} = applyFilters(data.items, query);
return {
mode: data.mode,
fetchedAt: data.fetchedAt,
note: data.note || null,
total: data.items.length,
count: items.length,
threshold,
items,
};
}

function errorHeaders(e) {
return e.setCookie? { "Set-Cookie": e.setCookie}: undefined;
}

// ---------- エンドポイントの処理 ----------

async function handleStatus(req, res) {
const configured = isLiveConfigured();
const tokens = configured? readTokens(req): null;
sendJson(res, 200, {
mode: configured? "live": "demo",
configured,
authenticated: Boolean(tokens && tokens.refreshToken),
lowStockDefault: LOW_STOCK_DEFAULT,
});
}

async function handleInventory(req, res) {
try {
const data = await loadItems(req);
const headers = data.setCookie? { "Set-Cookie": data.setCookie}: undefined;
sendJson(res, 200, inventoryResponse(data, getQuery(req)), headers);
} catch (e) {
const status = e.code === "NEED_AUTH"? 401: 500;
sendJson(res, status, { error: e.message, code: e.code || "ERROR"}, errorHeaders(e));
}
}

async function handleRefresh(req, res) {
cache = { items: null, fetchedAt: 0};
await handleInventory(req, res);
}

async function handleLogin(req, res) {
if (!isLiveConfigured()) {
return sendJson(res, 400, {
error: "BOSSの認証情報（クライアントID・シークレット）が設定されていません。環境変数を設定してください。",
});
}
const state = crypto.randomBytes(16).toString("hex");
redirect(res, boss.getAuthorizeUrl(state), [stateCookie(state)]);
}

async function handleCallback(req, res) {
const q = getQuery(req);
const code = q.get("code");
const state = q.get("state");
const errParam = q.get("error");
const cookies = parseCookies(req);
const fail = (msg) =>
redirect(res, `/?auth=error&message=${encodeURIComponent(msg)}`, [clearStateCookie()]);
if (errParam) {
return fail("BOSSの認証が拒否されました: " + errParam);
}
if (!code ||!state || cookies[STATE_COOKIE]!== state) {
return fail("認証の確認ができませんでした。もう一度お試しください。");
}
try {
const tokens = await boss.exchangeCode(code);
cache = { items: null, fetchedAt: 0};
redirect(res, "/?auth=ok", [tokensCookie(tokens), clearStateCookie()]);
} catch (e) {
fail(e.message);
}
}

// Vercel Functionsのラッパー用：処理中の例外を500 JSONに変える。
function withErrorHandling(handler) {
return async (req, res) => {
try {
await handler(req, res);
} catch (e) {
console.error(e);
sendJson(res, 500, { error: e.message, code: e.code || "ERROR"});
}
};
}

module.exports = {
getPath,
getQuery,
isLiveConfigured,
handleStatus,
handleInventory,
handleRefresh,
handleLogin,
handleCallback,
withErrorHandling,
// テスト用（暗号化・復号の往復確認に使う）。本番の処理では使わない。
internals: { encryptJson, decryptJson, parseCookies, tokensCookie, clearTokensCookie},
};

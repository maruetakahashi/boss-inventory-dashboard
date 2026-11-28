"use strict";
// BOSS外部連携API クライアント（読み取り専用：GetInventory）
// 認証情報は環境変数からのみ読む。ここに秘密情報を直書きしないこと。
//
// 確認済みの仕様（BOSSマニュアル 2026-11-21確認）：
// - APIホスト: https://api.boss-oms.jp/BOSS-API/
// - 在庫取得: GET /v1/inventory/list（fromDateTime〜toDateTimeの期間に更新のあった商品）
// - 認証: OAuth 2.0 + OpenID Connect
// - 認可URL: https://auth.boss-oms.jp/realms/boss/protocol/openid-connect/auth
// - スコープ: "order inventory mow-shipment" を含む
// - access_token: 5分 / refresh_token: 30日（自動更新）
//
// 未確定の点（README参照）：トークンエンドポイントのURLと
// GetInventoryのクエリパラメータ形式は、Keycloakの標準パターンと
// マニュアルの記述から推定している。実接続時にマニュアルで要確認。

const API_BASE = (process.env.BOSS_API_BASE || "https://api.boss-oms.jp/BOSS-API/").replace(/\/+$/, "");
const AUTH_BASE = (process.env.BOSS_AUTH_BASE || "https://auth.boss-oms.jp/realms/boss").replace(/\/+$/, "");
const TOKEN_URL = `${AUTH_BASE}/protocol/openid-connect/token`;
const AUTHORIZE_URL = `${AUTH_BASE}/protocol/openid-connect/auth`;
const SCOPE = process.env.BOSS_SCOPE || "order inventory mow-shipment";
const INVENTORY_DAYS = parseInt(process.env.BOSS_INVENTORY_DAYS || "90", 10);

// トークンはメモリ内のみに保持する（ファイルやDBには保存しない）。
// サーバーを再起動すると消えるので、その場合はもう一度「BOSSと連携する」から認証する。
const tokens = { accessToken: null, refreshToken: null, expiresAt: 0 };

function isConfigured() {
  return Boolean(process.env.BOSS_CLIENT_ID && process.env.BOSS_CLIENT_SECRET);
}

function hasTokens() {
  return Boolean(tokens.refreshToken);
}

function redirectUri() {
  return process.env.BOSS_REDIRECT_URI || "";
}

function getAuthorizeUrl(state) {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: process.env.BOSS_CLIENT_ID,
    redirect_uri: redirectUri(),
    scope: SCOPE,
    state,
  });
  return `${AUTHORIZE_URL}?${params.toString()}`;
}

async function postToken(body) {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body).toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      `トークン取得に失敗しました（HTTP ${res.status}）: ${(data.error || "")} ${(data.error_description || "")}`.trim()
    );
    err.code = "TOKEN_ERROR";
    err.status = res.status;
    throw err;
  }
  return data;
}

function storeTokens(data) {
  tokens.accessToken = data.access_token || null;
  if (data.refresh_token) tokens.refreshToken = data.refresh_token;
  // access_tokenは5分で切れる。30秒の余裕を見て期限を設定する。
  tokens.expiresAt = Date.now() + (data.expires_in ? data.expires_in * 1000 : 5 * 60 * 1000) - 30 * 1000;
}

async function exchangeCode(code) {
  const data = await postToken({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri(),
    client_id: process.env.BOSS_CLIENT_ID,
    client_secret: process.env.BOSS_CLIENT_SECRET,
  });
  storeTokens(data);
  return { ok: true };
}

async function getAccessToken() {
  if (tokens.accessToken && Date.now() < tokens.expiresAt) return tokens.accessToken;
  if (!tokens.refreshToken) {
    const err = new Error("BOSSの認証がまだ完了していません。「BOSSと連携する」ボタンから認証してください。");
    err.code = "NEED_AUTH";
    throw err;
  }
  const data = await postToken({
    grant_type: "refresh_token",
    refresh_token: tokens.refreshToken,
    client_id: process.env.BOSS_CLIENT_ID,
    client_secret: process.env.BOSS_CLIENT_SECRET,
  });
  storeTokens(data);
  return tokens.accessToken;
}

function numOrNull(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function normalizeItem(raw) {
  const warehouses = Array.isArray(raw.warehouseInventories) ? raw.warehouseInventories : [];
  return {
    skuCode: raw.skuCode || raw.sku || "",
    janCode: raw.janCode || raw.jan || "",
    saleableCount: numOrNull(raw.saleableCount),
    allocatedInventory: numOrNull(raw.allocatedInventory),
    actualWarehouseInventory: numOrNull(raw.actualWarehouseInventory),
    warehouseInventories: warehouses.map((w) => ({
      name: w.warehouseName || w.warehouseCode || w.name || "倉庫",
      saleableCount: numOrNull(w.saleableCount),
      actualWarehouseInventory: numOrNull(w.actualWarehouseInventory),
    })),
    // 更新日時の項目名はAPIの返り値で確認する。よくある名前を順に探す。
    updatedAt: raw.updatedAt || raw.updateDateTime || raw.lastUpdatedAt || raw.updatedDateTime || null,
  };
}

async function fetchInventory() {
  const accessToken = await getAccessToken();
  const to = new Date();
  const from = new Date(to.getTime() - INVENTORY_DAYS * 24 * 60 * 60 * 1000);
  const params = new URLSearchParams({
    fromDateTime: from.toISOString(),
    toDateTime: to.toISOString(),
  });
  const url = `${API_BASE}/v1/inventory/list?${params.toString()}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (res.status === 401) {
    tokens.accessToken = null;
    const err = new Error("BOSSの認証が切れました。再認証してください。");
    err.code = "NEED_AUTH";
    throw err;
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const err = new Error(
      `BOSS在庫の取得に失敗しました（HTTP ${res.status}）${text ? ": " + text.slice(0, 200) : ""}`
    );
    err.code = "BOSS_API_ERROR";
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  const list = Array.isArray(data) ? data : data.items || data.inventories || data.list || [];
  return list.map(normalizeItem);
}

module.exports = { isConfigured, hasTokens, getAuthorizeUrl, exchangeCode, fetchInventory };

"use strict";
// 管理画面のフロントエンド。サーバーの /api/* を呼んで一覧を表示するだけ。
// 在庫の書き換えはしない（v1は読み取り専用）。

const tbody = document.getElementById("tbody");
const searchInput = document.getElementById("searchInput");
const lowOnlyCheck = document.getElementById("lowOnlyCheck");
const thresholdInput = document.getElementById("thresholdInput");
const countLabel = document.getElementById("countLabel");
const fetchedAtEl = document.getElementById("fetchedAt");
const modeBadge = document.getElementById("modeBadge");
const demoBanner = document.getElementById("demoBanner");
const authBanner = document.getElementById("authBanner");
const errorBox = document.getElementById("errorBox");
const okBox = document.getElementById("okBox");
const refreshBtn = document.getElementById("refreshBtn");
const authBtn = document.getElementById("authBtn");

let currentThreshold = 5;

function fmtNum(n) {
  return n === null || n === undefined ? "—" : String(n);
}

function fmtDate(s) {
  if (!s) return "—";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" });
}

function render(items, threshold, total) {
  countLabel.textContent = `${items.length} / ${total}件`;
  if (items.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7">該当する商品がありません。</td></tr>';
    return;
  }
  tbody.innerHTML = items.map((it) => {
    const low = it.saleableCount !== null && it.saleableCount <= threshold;
    const out = it.saleableCount === 0;
    const cls = out ? "out" : low ? "low" : "";
    const wh = (it.warehouseInventories || [])
      .map((w) => `${w.name}：${fmtNum(w.saleableCount)}`)
      .join(" / ") || "—";
    return `<tr class="${cls}">
      <td>${escapeHtml(it.skuCode)}</td>
      <td>${escapeHtml(it.janCode || "—")}</td>
      <td class="num">${fmtNum(it.saleableCount)}</td>
      <td class="num">${fmtNum(it.allocatedInventory)}</td>
      <td class="num">${fmtNum(it.actualWarehouseInventory)}</td>
      <td class="warehouse">${escapeHtml(wh)}</td>
      <td>${escapeHtml(fmtDate(it.updatedAt))}</td>
    </tr>`;
  }).join("");
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
}

function showError(msg) {
  errorBox.textContent = msg;
  errorBox.hidden = false;
}

async function load(refresh) {
  errorBox.hidden = true;
  refreshBtn.disabled = true;
  refreshBtn.textContent = "更新中…";
  try {
    const params = new URLSearchParams({
      search: searchInput.value.trim(),
      lowOnly: lowOnlyCheck.checked ? "1" : "0",
      threshold: thresholdInput.value || "5",
    });
    const url = refresh ? `/api/refresh?${params.toString()}` : `/api/inventory?${params.toString()}`;
    const res = await fetch(url, refresh ? { method: "POST" } : undefined);
    const data = await res.json();
    if (!res.ok) {
      if (res.status === 401) authBanner.hidden = false;
      throw new Error(data.error || "在庫の取得に失敗しました");
    }
    currentThreshold = data.threshold;
    render(data.items, data.threshold, data.total);
    fetchedAtEl.textContent = data.fetchedAt
      ? `取得日時：${fmtDate(data.fetchedAt)}${data.mode === "demo" ? "（デモデータ）" : ""}`
      : "";
  } catch (e) {
    showError(e.message);
    tbody.innerHTML = '<tr><td colspan="7">在庫を表示できませんでした。</td></tr>';
  } finally {
    refreshBtn.disabled = false;
    refreshBtn.textContent = "更新する";
  }
}

async function initStatus() {
  try {
    const res = await fetch("/api/status");
    const st = await res.json();
    if (st.mode === "demo") {
      modeBadge.textContent = "デモモード";
      modeBadge.className = "badge badge-demo";
      demoBanner.hidden = false;
    } else {
      modeBadge.textContent = "BOSS連携中";
      modeBadge.className = "badge badge-live";
      demoBanner.hidden = true;
      if (!st.authenticated) {
        authBanner.hidden = false;
        authBtn.hidden = false;
      }
    }
    if (st.lowStockDefault) thresholdInput.value = st.lowStockDefault;
  } catch (e) {
    modeBadge.textContent = "状態不明";
  }
}

refreshBtn.addEventListener("click", () => load(true));
authBtn.addEventListener("click", () => { location.href = "/api/auth/login"; });
searchInput.addEventListener("input", () => load(false));
lowOnlyCheck.addEventListener("change", () => load(false));
thresholdInput.addEventListener("change", () => load(false));

// 認証コールバック後の ?auth=ok / ?auth=error を表示する
const q = new URLSearchParams(location.search);
if (q.get("auth") === "ok") {
  okBox.hidden = false;
  authBanner.hidden = true;
} else if (q.get("auth") === "error") {
  showError(q.get("message") || "BOSSの認証に失敗しました。");
}

initStatus().then(() => load(false));

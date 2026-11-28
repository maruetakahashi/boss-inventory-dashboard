"use strict";
// デモモード用のサンプル在庫データ。
// BOSSの認証情報が設定されていないときに画面の見た目と動きを確認するためのもので、
// BOSSの本物の在庫データではない。JANコードもダミー。
// wd379ls系は2026-11-25のAmazonテストで使った15SKUと同じ組み合わせ。
// 数値は画面確認用のサンプルで、実際の在庫数ではない。

const demoItems = [
  { skuCode: "wd379ls_BK_FS_XS", janCode: "4900000000001", saleableCount: 8, allocatedInventory: 1, actualWarehouseInventory: 9, warehouseInventories: [{ name: "自社倉庫", saleableCount: 8, actualWarehouseInventory: 9 }], updatedAt: "2026-11-27T09:12:00+09:00" },
  { skuCode: "wd379ls_BK_FS_S", janCode: "4900000000002", saleableCount: 12, allocatedInventory: 2, actualWarehouseInventory: 14, warehouseInventories: [{ name: "自社倉庫", saleableCount: 12, actualWarehouseInventory: 14 }], updatedAt: "2026-11-27T09:12:00+09:00" },
  { skuCode: "wd379ls_BK_FS_M", janCode: "4900000000003", saleableCount: 3, allocatedInventory: 0, actualWarehouseInventory: 3, warehouseInventories: [{ name: "自社倉庫", saleableCount: 3, actualWarehouseInventory: 3 }], updatedAt: "2026-11-26T17:40:00+09:00" },
  { skuCode: "wd379ls_BK_FS_L", janCode: "4900000000004", saleableCount: 6, allocatedInventory: 1, actualWarehouseInventory: 7, warehouseInventories: [{ name: "自社倉庫", saleableCount: 6, actualWarehouseInventory: 7 }], updatedAt: "2026-11-27T09:12:00+09:00" },
  { skuCode: "wd379ls_BK_FS_XL", janCode: "4900000000005", saleableCount: 0, allocatedInventory: 0, actualWarehouseInventory: 0, warehouseInventories: [{ name: "自社倉庫", saleableCount: 0, actualWarehouseInventory: 0 }], updatedAt: "2026-11-25T15:20:00+09:00" },
  { skuCode: "wd379ls_OR_FS_XS", janCode: "4900000000006", saleableCount: 2, allocatedInventory: 0, actualWarehouseInventory: 2, warehouseInventories: [{ name: "自社倉庫", saleableCount: 2, actualWarehouseInventory: 2 }], updatedAt: "2026-11-26T17:40:00+09:00" },
  { skuCode: "wd379ls_OR_FS_S", janCode: "4900000000007", saleableCount: 5, allocatedInventory: 1, actualWarehouseInventory: 6, warehouseInventories: [{ name: "自社倉庫", saleableCount: 5, actualWarehouseInventory: 6 }], updatedAt: "2026-11-26T17:40:00+09:00" },
  { skuCode: "wd379ls_OR_FS_M", janCode: "4900000000008", saleableCount: 4, allocatedInventory: 0, actualWarehouseInventory: 4, warehouseInventories: [{ name: "自社倉庫", saleableCount: 4, actualWarehouseInventory: 4 }], updatedAt: "2026-11-26T17:40:00+09:00" },
  { skuCode: "wd379ls_OR_FS_L", janCode: "4900000000009", saleableCount: 1, allocatedInventory: 0, actualWarehouseInventory: 1, warehouseInventories: [{ name: "自社倉庫", saleableCount: 1, actualWarehouseInventory: 1 }], updatedAt: "2026-11-26T17:40:00+09:00" },
  { skuCode: "wd379ls_OR_FS_XL", janCode: "4900000000010", saleableCount: 0, allocatedInventory: 0, actualWarehouseInventory: 0, warehouseInventories: [{ name: "自社倉庫", saleableCount: 0, actualWarehouseInventory: 0 }], updatedAt: "2026-11-25T15:20:00+09:00" },
  { skuCode: "wd379ls_WH_FS_XS", janCode: "4900000000011", saleableCount: 15, allocatedInventory: 3, actualWarehouseInventory: 18, warehouseInventories: [{ name: "自社倉庫", saleableCount: 10, actualWarehouseInventory: 12 }, { name: "RSL倉庫", saleableCount: 5, actualWarehouseInventory: 6 }], updatedAt: "2026-11-27T09:12:00+09:00" },
  { skuCode: "wd379ls_WH_FS_S", janCode: "4900000000012", saleableCount: 9, allocatedInventory: 2, actualWarehouseInventory: 11, warehouseInventories: [{ name: "自社倉庫", saleableCount: 9, actualWarehouseInventory: 11 }], updatedAt: "2026-11-27T09:12:00+09:00" },
  { skuCode: "wd379ls_WH_FS_M", janCode: "4900000000013", saleableCount: 7, allocatedInventory: 0, actualWarehouseInventory: 7, warehouseInventories: [{ name: "自社倉庫", saleableCount: 7, actualWarehouseInventory: 7 }], updatedAt: "2026-11-27T09:12:00+09:00" },
  { skuCode: "wd379ls_WH_FS_L", janCode: "4900000000014", saleableCount: 11, allocatedInventory: 1, actualWarehouseInventory: 12, warehouseInventories: [{ name: "自社倉庫", saleableCount: 11, actualWarehouseInventory: 12 }], updatedAt: "2026-11-27T09:12:00+09:00" },
  { skuCode: "wd379ls_WH_FS_XL", janCode: "4900000000015", saleableCount: 4, allocatedInventory: 0, actualWarehouseInventory: 4, warehouseInventories: [{ name: "自社倉庫", saleableCount: 4, actualWarehouseInventory: 4 }], updatedAt: "2026-11-26T17:40:00+09:00" },
  { skuCode: "wd644mi_M", janCode: "4900000000016", saleableCount: 5, allocatedInventory: 0, actualWarehouseInventory: 5, warehouseInventories: [{ name: "自社倉庫", saleableCount: 5, actualWarehouseInventory: 5 }], updatedAt: "2026-11-26T16:00:00+09:00" },
  { skuCode: "wd514ls_BK_M", janCode: "4900000000017", saleableCount: 0, allocatedInventory: 0, actualWarehouseInventory: 0, warehouseInventories: [{ name: "自社倉庫", saleableCount: 0, actualWarehouseInventory: 0 }], updatedAt: "2026-11-25T15:20:00+09:00" },
  { skuCode: "wd650dr_WH_S", janCode: "4900000000018", saleableCount: 6, allocatedInventory: 1, actualWarehouseInventory: 7, warehouseInventories: [{ name: "自社倉庫", saleableCount: 6, actualWarehouseInventory: 7 }], updatedAt: "2026-11-27T09:12:00+09:00" },
];

module.exports = { demoItems };

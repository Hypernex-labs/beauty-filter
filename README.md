# @hypernex-labs/beauty-filter

瀏覽器端人像美顏（WebGL2 + MediaPipe）。靜態圖用 `create`，即時鏡頭用 `getUserMediaBeauty`。獨立 repo：[Hypernex-labs/beauty-filter](https://github.com/Hypernex-labs/beauty-filter)。建置與 [@hypernex-labs/snapdog-booth-sdk](https://github.com/Hypernex-labs/snapdog-booth-platform/tree/main/packages/booth-sdk) 相同：`tsup` 產出 ESM／CJS 與型別。

互動調參頁可沿用專案內 `韓系美顏前處理.html`。

---

## 安裝

```bash
pnpm add @hypernex-labs/beauty-filter
```

GitHub Packages（與 booth-sdk 相同 registry 時）：

```bash
pnpm add @hypernex-labs/beauty-filter --registry https://npm.pkg.github.com
```

本套件依賴 `@mediapipe/face_mesh`、`@mediapipe/selfie_segmentation`；WASM 從安裝後的 `node_modules` 載入（僅 SIMD 版）。使用方 bundler 需能服務 `node_modules` 靜態檔，或在 monorepo 內用 `exports.development` 指向 `src` 直連原始碼。

---

## 本機開發（套件作者）

```bash
pnpm install
pnpm build          # dist/
pnpm dev            # tsup --watch
pnpm check-types
pnpm lint
```

### 在應用專案裡連結開發版

`package.json` 的 `exports` 含 **`development`** 條件（Vite 等預設會用）：

```ts
import { create, kbeauty } from '@hypernex-labs/beauty-filter';
```

會解析到 `./src/index.ts`，無需每次先 `build`。發佈或純 Node 解析時走 `./dist/*`。

---

## `create`

```ts
import { create, kbeauty } from '@hypernex-labs/beauty-filter';

await create('https://example.com/photo.jpg');
await create(blob);
await create(file, kbeauty);
await create(url, kbeauty, { userFlip: true });
```

| 參數 | 說明 |
|------|------|
| `image` | `string`（`http`/`https`）或 `Blob` / `File` |
| `filter?` | `FilterSettings`；省略時 `filtered: false` |
| `options.userFlip?` | 自拍水平翻轉（有濾鏡時） |

回傳：`{ blob, width, height, filtered, faces? }`

---

## `getUserMediaBeauty`（即時鏡頭）

```ts
import { getUserMediaBeauty, kbeauty } from '@hypernex-labs/beauty-filter';

const cam = await getUserMediaBeauty({
  filter: kbeauty,
  mirror: true,
  canvas: document.querySelector('#preview'),
  detectIntervalMs: 250,
});

document.body.append(cam.canvas);

cam.setFilter(kbeauty);
const photo = await cam.capture(0.92);
const rtcStream = cam.captureStream(30);
cam.stop();
```

---

## 子路徑 export

| import | 內容 |
|--------|------|
| `@hypernex-labs/beauty-filter` | `create`、`getUserMediaBeauty`、`BeautyEngine`、型別、`DEFAULT_SETTINGS` |
| `@hypernex-labs/beauty-filter/filters` | `kbeauty`、`filters` |
| `@hypernex-labs/beauty-filter/filters/kbeauty` | `kbeauty.json` |

### 更新內建濾鏡參數

1. 在調參頁調整後複製設定 JSON  
2. 貼到 `src/filters/kbeauty.json`（可只含臉部群組，其餘補預設）  
3. `pnpm build`

---

## 環境

- 瀏覽器：WebGL2 + WASM SIMD（Chrome 91+、Firefox 89+、Safari 16.4+）
- Node **>= 20**（建置用）
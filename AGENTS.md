# 冰岛环线

运行和构建见 `README.md`。GDD 正本是 `docs/GDD.md`（用户 2026-11-28 定：以本地版为准，改正文直接改它，进展表也记在这里）。在线 Claude Doc https://claude.ai/artifact/Hu8Hd5tm6bwNcxu5Ux2fhr 只作分享副本，用户要分享时再同步。

## 用户定的

- 1:1 真实冰岛地形 + 真实路网（OSM、哥白尼 DEM、WorldCover），开放世界，要「地平线那种体验」（只取结构，不照搬名字和外观）。
- 分工：我规划、写任务书（`docs/tasks/`）、验收；Astra 做主线。用户离开期间全权推进，落地后汇报。界面外壳（`src/shell/`、`ui.js`、`ui.css`）由我亲手做。
- 全局只做横屏（2026-12-21），不写竖屏样式；body 恒有 `landscape` 类，竖屏只显示 `#rotate` 提示。
- 界面风格「路牌与等高线」：玄武岩黑、冰川白、熔岩橙、路牌蓝、铜银金（样张 `docs/ui/`）。
- 音乐先用半岛环线的海岸曲；9.5 MiB 包里给音乐留 0.6 MiB。
- 画质：程序化材质到不了照片质感，允许 WebP/JPG 贴图（image_gen 生成地表正射照片做平铺）；车用本机 Blender 脚本建模。

## 约束与经验

- 小红书 zip 只收 html/css/js/图片/woff/json，`.bin` 整包被拒 → 高程存无损 PNG（R+G 16 位）。不用 Worker（会被标高消耗、只在 Android 13+ 跑）。
- 采样器上限每程序 ≤ 14（手机 16）。
- 验收测量：`pnpm exec vite preview --port 5352`，再 `WAIT=8000 node tools/cdp.mjs "http://localhost:5352/?auto&quality=精致[&at=lat,lon,heading]" tools/realtime.js`，过滤掉 three 警告再看。5356 的 vite preview 只听 [::1]，脚本设 `LONGROAD_HOST=localhost`；5351 常被占，用 `LONGROAD_PORT=5354`。
- Astra 的沙箱里 Chrome 起不了 Metal，M3 实测由我跑。Astra 改代码时开发页会不停刷新，测试改用 `vite build --mode m3 --outDir <scratch>` 加静态服务器。
- Astra 曾把外壳和音乐从发行包排除，验收时检查。外壳要静态 import（动态 import 在 iife 输出下会出 EMPTY_IMPORT_META）。
- 执行方的「数量清单」会交齐但质感不够：任务书要写清每个英雄地标的画面标准，并要求近景人眼截图。
- 首页在 `src/shell/home.js`，公路之旅在 `src/game/trips.js`。启动带 `?auto/event/at/drive/debug` 跳过首页；`__g.trip()` 取当前公路之旅（改 `route.index` 和车位可快速测终点结算）。
- 等用户的事列在 GDD 末节（真机预览、上传、排行榜、赞赏、封面简介）。

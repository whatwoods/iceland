# 冰岛环线

运行和构建见 `README.md`。GDD 正本是 `docs/GDD.md`（用户 2026-11-28 定：以本地版为准，改正文直接改它，进展表也记在这里）。在线 Claude Doc https://claude.ai/artifact/Hu8Hd5tm6bwNcxu5Ux2fhr 只作分享副本，用户要分享时再同步。

## 用户定的

- 1:1 真实冰岛地形 + 真实路网（OSM、哥白尼 DEM、WorldCover），开放世界，要「地平线那种体验」（只取结构，不照搬名字和外观）。
- 分工：我规划、写任务书（`docs/tasks/`）、验收；Astra 做主线。用户离开期间全权推进，落地后汇报。界面外壳（`src/shell/`、`ui.js`、`ui.css`）由我亲手做。
- 全局只做横屏（2026-12-21），不写竖屏样式；body 恒有 `landscape` 类，竖屏只显示 `#rotate` 提示。
- 界面风格「疾风」（2026-12-23）：得意黑巨字、墨黑斜切、强调色跟车漆走；手机和电脑各设计一套，不是放大（样张 `docs/ui/v2/`，规则见 GDD「界面」）。对齐地平线的节奏，不用该系列的商标、图标、音乐或界面素材。
- 倒带不限次数，奖牌照拿，用过倒带的用时不算个人最佳。
- 目标平台是 B 站 Toy，压缩后按 100 MB 开发（2026-12-26，待用户向平台申请）。小红书的 10 MB 和文件类型限制不再管；`release/iceland-ring.zip` 是最后一版小红书包。
- 车库扩至 32 台，新增车入库前查作者、网格与内饰，不下载低质 AI 车模（2026-12-26）；口径见 `docs/garage.md`，代码里别写死台数。
- 音乐先用半岛环线的海岸曲。
- 原有 14 台车使用车模库真车，沿用 2026-12-22 的授权约定。新增车的署名保留在设置页和 CREDITS.md，按车模库正式来源表更新。
- 路面引导带固定用蓝色，不跟强调色走：蓝、黄、红表示车速是否过快（2026-12-23）。
- 画质：程序化材质到不了照片质感，允许 WebP/JPG 贴图（image_gen 生成地表正射照片做平铺）；车从车模库取。

## 约束与经验

- Toy：入口 index.html 解压后不到 1 MB，图片单边不到 10000 像素，可以 `fetch` 包内的 `.bin`。提交前先让用户看预览并明确同意。
- 首屏要快：按地点、按车用到才下载，没到时先显示粗的，到了再换。
- 换车、加车：`node tools/sync-cars.mjs [车模库目录] [车号]`，车单在脚本开头；尺寸写进 `src/generated/garage.js`，`src/drive/specs.js` 里的 `size` 要跟着改，再跑 `tools/drive/bench.mjs --sheet` 和 `tools/drive/parts-sheet.mjs` 更新车库性能表，用 `tools/p3-check.mjs --print` 换上新的出厂参数哈希。改装数字在 `src/drive/parts.js`，天赋在 `src/game/mastery.js`，改完跑 `tools/p3-check.mjs`。座舱和近景车身是 `public/cars/` 里的单独文件，切到车内视角才下载座舱。
- 采样器上限每程序 ≤ 14（手机 16）。
- `geoMaps` 共 6 层，空位已分完：第四层右下角是米湖水格和辫流图，第五层左下 1024² 是远山高程、其余是河图，第六层 1024 列往右归机场和冰湖（按地点换入）。再借空位先查 `river-channels.js` 和 `local-places.js`，撞了不报错，只会画面和水深一起错。
- 改了河网跑 `node tools/race-check.mjs`：越野赛线进水用 `race-lines.mjs <赛事号>` 挪（自动给 `rev` 加一），再 `race-tune.mjs all <赛事号>`。
- 换入 `geoMaps` 的局部图只补传改动的矩形（`geo.fine.copy(层, x, y, w, h)`），别整层 `needsUpdate`，会卡一帧。行驶长帧用 `tools/long-frames.mjs` 量。
- `photoGround`、`photoResponse` 的层号表在 `photo-textures.js`：地形、路面、水面共用，加层先看那里，别各自往后排。
- 水（海、湖、河、涉水口、湿沙）画在地形着色器里：`water-shade.js` 定水色和反射，`shore-ground.js` 的 `surfAt` 管近岸浪，改之前看 `docs/水体.md`。
- 草簇改颜色后要和裸地对色：同一机位有草、没草各拍一张，框内比值应在 0.94–1.06（`meadow-cards.js` 的 `away`）。
- 石头的位置只由 `rocks.js` 的 `solidRocks` 给，画面和碰撞同一份；野外赛的赛道两侧十米自动不放。
- 雷克雅内斯苔藓熔岩的范围有两份：`projection.js` 的 `westLava` 和 `volcanic-ground.js` 的 `mossyLava`，改一处必改另一处。
- 性能面板在 `src/ui/perf.js`，设置「界面」里分关、简单、详细三档；详细档检测 WebGPU 是否可用。只显示，不上传。
- 改了界面文字要重跑 `tools/fonts.py` 裁字体（用法在脚本开头），否则缺字会掉回系统字体。
- 样式用 rem（1rem = 设计稿 10 px），手机规则写 `body.phone`，电脑写 `body.pc`；强调色用 `var(--y)`，画布里用 `theme.y`。
- 赛前镜头只在 `game.start(e, 直达, 重来, true)` 时放；`?event` 和测试直接倒数。测首页用 `?home`，否则新存档会先放开场。
- 截图看画面用 `tools/look.mjs`（容器里是软件渲染，帧时不作数）。
- 验收测量：`pnpm exec vite preview --port 5352`，再 `WAIT=8000 node tools/cdp.mjs "http://localhost:5352/?auto&quality=精致[&at=lat,lon,heading]" tools/realtime.js`，过滤掉 three 警告再看。5356 的 vite preview 只听 [::1]，脚本设 `LONGROAD_HOST=localhost`；5351 常被占，用 `LONGROAD_PORT=5354`。
- 精致档帧时上限：基础款 M3 每机位均值 10 毫秒（用户定），改画面后按 `docs/M3精致档实测.md` 复测。
- 实时画面里别让采样方向逐帧旋转（环境遮蔽、软阴影）：TAA 的邻域裁剪留不住历史，车影会闪。改后处理后跑 `tools/vehicle-check.mjs --continuity`。
- 新加会中途切换的材质变体要在启动时实际画一次（`main.js` 的 `warm`）：`compile` 不建 Metal 管线，首次绘制会卡一百多毫秒。
- 地表颜色三档共用 `ground-cache.js`，别给低档另写配色。命令行画质参数是 `low|mid|high`，写错会落到自动档。
- 熔岩用 Poly Haven 扫描岩（`lava-scans.js`），别换回程序生成的团块。
- 带 `playwright` 的检查脚本要设 `CHROME_BIN` 和 `NODE_PATH`。
- 量帧时前先看显卡占用（`ioreg -r -d 1 -c IOAccelerator`）：别的项目同时在跑会偏高 2–5 毫秒，这种数不作数。
- 本机真 GPU 拍图、量不限帧的帧时用 `tools/gpu-look.mjs`（机位表 `tools/gpu-views.json`，全机一把锁）；codex 关沙箱后能直接用。改代码时开发页会不停刷新，测试改用 `vite build --mode m3 --outDir <scratch>` 加静态服务器。
- Astra 曾把外壳和音乐从发行包排除，验收时检查。外壳要静态 import（动态 import 在 iife 输出下会出 EMPTY_IMPORT_META）。
- 执行方的「数量清单」会交齐但质感不够：任务书要写清每个英雄地标的画面标准，并要求近景人眼截图。
- `src/core/` 是驾驶内核的拷贝，不在这里改；版本见 `src/core/VERSION`。接法在 `src/drive/`：`motion.js` 包一层，`specs.js` 是当前车库的规格，`surfaces.js` 是路面，`solids.js` 是碰撞体。手感和音量数字只由用户真机定。
- 物理换代时把 `src/game/progress.js` 的 `PHYS` 加一：旧用时不再当个人最佳，旧幽灵不加载，奖牌留着。
- 建筑占地会按路面往后收（`settlement-data.js` 的 `offRoad`），画面和碰撞读同一份；新加房屋走 `houses()`，别另存一份。
- B 站云存档只在离开、暂停、结算时写（平台按整个作品共享调用额度）。
- 首页在 `src/shell/home.js`，公路之旅在 `src/game/trips.js`。启动带 `?auto/event/at/drive/debug` 跳过首页和开场；`__g.trip()` 取当前公路之旅（改 `route.index` 和车位可快速测终点结算）。
- 主线是环岛护照（`docs/career.md`）：印记全由存档推算，不另存；改印记数、奖金、赛事后跑 `node tools/career-sim.mjs`。赛事长度用 `node tools/m3-content.mjs --trim` 裁。
- 设置：默认值和取值在 `src/settings.js`，页面在 `src/shell/settings.js`，生效在 `main.js` 的 `applySetting`；加一项三处都要有，改完跑 `node tools/settings-check.mjs`。键盘动作按 `keyOf(settings, 动作)` 取键，文案里别写死字母。
- 玩法事件走 `src/game/bus.js`（`on`/`tell`），新系统听事件，别往赛事代码里插。
- `replaceChildren` 和 `append` 不过滤空值，会把 null 印在画面上；空位传 `''` 或先过滤。
- 驾驶时的提示一律走 `screen.notify`（排队，一次一条，`src/game/notices.js`）；讲解走 `guide.js` 的 `tips`，新功能要先想好第几分钟露面，改完跑 `node tools/guide-check.mjs`。
- “直接去”的落点在 `src/game/drop.js`；挪了挑战、景点或改了路网，跑 `node tools/drop-check.mjs`。
- 挪了景点、温泉或改了路网，跑 `node tools/arrive-check.mjs --write` 重写 `src/generated/stops.js`；「下一步」的规则在 `src/game/next.js`，改完跑 `tools/next-check.mjs`；路上弹的话每条都带分量（`rank`），一分钟最多两条，查 `tools/notice-check.mjs`、`tools/pace-check.mjs`。
- 普通赛事的对手系数在 `src/game/rivals.js`（没有追赶）；改系数、赛道或车的手感后跑 `node tools/race-tune.mjs rivals|all` 重写配速和牌线，再跑 `node tools/race-check.mjs`。挪赛道要给赛事的 `rev` 加一，旧用时才会作废。赛事数据重新生成后先 `race-lines.mjs` 再 `race-tune.mjs all`。
- 画面剩下的毛病、六个真实性专项的顺序和验收线在 `docs/画面待办.md`。
- 等用户的事列在 GDD 末节（真机预览、上传、排行榜、赞赏、封面简介）。

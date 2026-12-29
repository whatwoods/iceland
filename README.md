# 冰岛环线

《冰岛环线》是一款以冰岛真实地形和路网为基础的 3D 公路赛车游戏。沿 1 号环线自由驾驶，也可以离开公路探索高地、黑沙滩和峡湾，参加沿途赛事与挑战，收集车辆和地标明信片。

![冰岛南岸的驾驶画面](docs/art-direction/coast-road-preview.jpg)

## 四人联机版

[在线试玩](https://iceland-ring-drive.wayaia.chatgpt.site)。首页点「联机」创建车队，分享邀请链接或六位房间码。车队只同步自由驾驶车辆，比赛和存档各自独立。

安装依赖后使用 Node.js 22.13 或更新版本运行 `pnpm dev:sites`。本地房间使用内存数据库，重启服务后清空。运行 `pnpm test:sites` 检查房间和车模，运行 `pnpm build:sites` 生成 Sites 客户端和 Worker。线上数据库绑定为 `DB`，迁移文件在 `drizzle/`。B 站单机版仍使用 `pnpm build`，两个构建共用 `dist/`，请顺序执行。

## 本地运行

准备 Node.js 22.12 或更新版本及 pnpm，然后运行：

```sh
pnpm install --frozen-lockfile
pnpm dev
```

打开 <http://localhost:5351>。用方向键或 WASD 驾驶，空格是手刹，C 换视角，B 后视，R 倒带，T 回到路上，M 地图，F 拍照，Esc 或 P 暂停。支持手柄。手机上左半屏按住拖动转向，右下是踏板，右半屏空白处拖动转头。

游戏共有 32 台可驾驶车辆、64 场赛事和 150 个路边挑战。车型和获取方式见[车库](docs/garage.md)。默认配乐为「海岸」。在「设置 → 声音 → 配乐」选择「环线」，可按探索或比赛轮播，也可点「下一首」切歌。

## 构建

安装 Python 3 后运行 `pnpm build`。网页构建产物在 `dist/`，B 站 Toy 包在 `release/iceland-ring-bili.zip`（开发预算 100 MB，按十进制压缩字节计，平台扩容待确认）。只打包，不上传。

## 检查

从显卡设备接手时，先看[复测点和待办](docs/路边连续性验收.md#显卡设备复测)。运行游戏只需本仓库。车模库 `whatwoods/car-models` 的 `codex/iceland-raid` 分支（`2747ba8`）用于再加工车辆，原始 GLB 按库约定不入 Git，可在该库运行 `node tools/imports/ring.mjs` 下载并校验本次新增的 18 份原件。驾驶内核已同步自 `whatwoods/drive-core` 的 `9dd935a`（0.14.4）。

[路边连续性验收](docs/路边连续性验收.md)列出岩石、地形、路灯、倒带和冰湖的复现方法，以及逐帧录像和自动检查命令。

鸣笛用键盘 H、手柄按下左摇杆，或双击触屏的视角区。夏季南岸多马群，东峡湾可找驯鹿，沿海可找海豹和鲸。

十种动物的网格随仓库提供。修改造型时，在单独的 Python 环境安装 `numpy`、`scipy`、`scikit-image` 和 `fast-simplification`，运行 `python3 tools/animals/bake.py` 生成 `public/animals/` 的近、中模和 `src/generated/animals.js` 的远模。骨骼关节和材质分区分别见 `src/world/animal-pose.js` 和 `src/world/animal-draw.js`。

```sh
node tools/garage-list.mjs --check               # 车库、原作署名和清单
node tools/garage-check.mjs                     # 车库筛选、选车与横屏布局
node tools/cockpit-check.mjs                    # 座舱仪表和后视镜
node tools/vehicle-check.mjs                    # 车身、昼夜、晴雨和画质切换
node tools/drive/check.mjs                      # 物理、声音、地形的断言
node tools/drive/fixture-solids.mjs --all       # 全车库高速撞柱、护栏、标牌和高度差
node tools/drive/impact-combo.mjs               # 撞飞、横扫、擦边、倒带和分数入账
node tools/drive/tree-solids.mjs                # 树干与各档模型、擦边测试
node tools/drive/street-solids.mjs              # 街灯、院墙、牧场和站台
node tools/drive/site-solids.mjs                # 地标、赛事和路遇
node tools/animals/check.mjs                    # 网格、触地、模型切换、马群起跑和野鸟复飞
node tools/animals/contact.mjs                  # 各车型高速接触、倒车和高度差
node tools/animals/distribution.mjs             # 夏季沿赛事路线每百米抽样，按区域统计
node tools/town-animals.mjs                     # 全岛沿线检查牧场、围栏和路面间距
node tools/roam-check.mjs                       # 路遇、羊群过门和计数
node tools/sound-check.mjs                     # 音效解码、材质撞击和配乐切换
node tools/drive/bench.mjs [车…] --sheet         # 台架：百公里、极速、抓地
node tools/drive/route.mjs airport-vik D 12 0    # 自动驾驶跑一段真实路线
node tools/drive/race.mjs .8 0/4                 # 自动驾驶跑赛事，看奖牌
node tools/ui-flow.mjs dist shots/ui touch,menus,race,map,signs   # 手指和手柄走一遍界面
node tools/ui-flow.mjs dist-bili shots/ui toy    # 假 SDK 走一遍 B 站云存档
node tools/look.mjs dist shots/look '名字|纬度,经度,朝向|时刻|天气|季节|机位'   # 截图
```

游戏代码在 `src/`，运行所需的资源和地理数据随仓库提供。开发资料在 `docs/`。地图数据、摄影素材及第三方代码的出处见 [CREDITS.md](CREDITS.md)。

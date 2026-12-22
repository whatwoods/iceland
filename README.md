# 冰岛环线

《冰岛环线》是一款以冰岛真实地形和路网为基础的 3D 公路赛车游戏。沿 1 号环线自由驾驶，也可以离开公路探索高地、黑沙滩和峡湾，参加沿途赛事与挑战，收集车辆和地标明信片。

![冰岛南岸的驾驶画面](docs/art-direction/coast-road-preview.jpg)

## 本地运行

准备 Node.js 22.12 或更新版本及 pnpm，然后运行：

```sh
pnpm install --frozen-lockfile
pnpm dev
```

打开 <http://localhost:5351>。用方向键或 WASD 驾驶，空格是手刹，C 换视角，B 后视，R 回到路上，M 地图，F 拍照，Esc 暂停。支持手柄。手机上左半屏按住拖动转向，右下是踏板，右半屏空白处拖动转头。

## 构建

安装 Python 3 后运行 `pnpm build`。网页构建产物在 `dist/`，小红书小工具包在 `release/iceland-ring.zip`。`pnpm build:bili` 再从同一份产物出 B 站 Toy 包 `release/iceland-ring-bili.zip`（只打包，不上传）。

## 检查

```sh
node tools/drive/check.mjs                      # 物理、声音、地形的断言
node tools/drive/bench.mjs [车…] --sheet         # 台架：百公里、极速、抓地
node tools/drive/route.mjs airport-vik D 12 0    # 自动驾驶跑一段真实路线
node tools/drive/race.mjs .8 0/4                 # 自动驾驶跑赛事，看奖牌
node tools/ui-flow.mjs dist shots/ui touch,menus,race,map,signs   # 手指和手柄走一遍界面
node tools/ui-flow.mjs dist-bili shots/ui toy    # 假 SDK 走一遍 B 站云存档
node tools/look.mjs dist shots/look '名字|纬度,经度,朝向|时刻|天气|季节|机位'   # 截图
```

游戏代码在 `src/`，运行所需的资源和地理数据随仓库提供。开发资料在 `docs/`。地图数据、摄影素材及第三方代码的出处见 [CREDITS.md](CREDITS.md)。

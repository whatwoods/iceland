# 出处

《冰岛环线》的地形、路网和地表使用下列地理数据。车辆模型取自车模库。引擎声由代码合成。

## 自己的项目

- `src/foliage/`：听雨园（tingyuyuan）的树木生成、叶簇图集、叶片/树皮材质和风，经 `games/rain-foliage` 移植。改动：风支持实例化。
- `src/core/`：驾驶内核（drive-core）0.14.1 的拷贝：车辆物理、驾驶层、碰撞、引擎和轮胎声、手柄、镜头、震动。
- `src/audio/`：半岛环线的声音底子，加上本作的电机声、环境声和近旁声源。
- `src/gt/skid.js`、`src/gt/rain.js`，以及 `src/modern.js` 里的水洼涟漪和车漆闪点：取自半岛环线 `app/src/render/` 的 `skid.js`、`rain.js`、`materials.js`、`paint.js`。

## 第三方

`public/tex/fall-rock.webp`（瀑布崖壁）由 Poly Haven 的 CC0 扫描材质拼成：`cliff_side`、`dark_rock`、`aerial_grass_rock`，https://polyhaven.com 。

引擎声合成（`src/core/kit/engine-audio/`）的设计来自 engine-sound-generator（Antonio-R1，MIT 许可）：
https://github.com/Antonio-R1/engine-sound-generator
该项目依据 S. Baldan, H. Lachambre, S. Delle Monache, P. Boussard, "Physically informed car engine sound synthesis for virtual and augmented environments", IEEE SIVE 2015。

<details>
<summary>Antonio-R1 的 MIT 许可全文</summary>

```text
MIT License

Copyright (c) 2021-2022 Antonio-R1

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

</details>

## 冰岛地理数据

- © OpenStreetMap contributors，ODbL 1.0。道路、林地、沿路湿地、单株树与树列的位置来自 Geofabrik 的冰岛提取。[数据许可](https://www.openstreetmap.org/copyright)
- Copernicus DEM GLO-30，© DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under COPERNICUS by the European Union and ESA。
- ArcticDEM v4.1 镶嵌图（地标局部地形和教会山），Polar Geospatial Center，明尼苏达大学，Porter et al. 2023，CC BY 4.0。[数据来源](https://www.pgc.umn.edu/data/arcticdem/)
- ESA WorldCover 2021 v200，© ESA WorldCover project 2021，CC BY 4.0。[数据来源](https://esa-worldcover.org/en/data-access)

- 地表真彩色影像使用 ESA WorldCover 2021 Sentinel-2 年度合成图，经 Terrascope 获取，重投影到 ISN93 后裁切、缩放并压缩。© ESA WorldCover project 2021，含修改后的 Copernicus Sentinel 数据（2021）。[数据与说明](https://esa-worldcover.org/en/data-access) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- 有雪和云影的地方改用 NASA Blue Marble: Next Generation 2004 年 8 月影像的颜色，经 NASA GIBS 获取，公有领域。

## 环境摄影素材

- 柏油、砂石路基、碎石和卵石使用 ambientCG 的 Asphalt015、Gravel043、Gravel040、Rocks006，均为 CC0。[柏油](https://ambientcg.com/a/Asphalt015) · [路基](https://ambientcg.com/a/Gravel043) · [碎石](https://ambientcg.com/a/Gravel040) · [卵石](https://ambientcg.com/a/Rocks006)
- 云的形状和明暗取自 Kloofendal 48d、Evening Road 01、Overcast Soil 三组全景（天空底色由程序计算），均为 CC0。[积云](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) · [高积云](https://polyhaven.com/a/evening_road_01_puresky) · [阴天](https://polyhaven.com/a/overcast_soil_puresky)
- 维克镇目标图以本作驾驶截图为基础生成，保存在 `docs/art-direction/`，用于同机位美术对照。

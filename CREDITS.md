# 出处

《冰岛环线》的地形、路网和地表使用下列地理数据。车辆模型取自车模库。引擎声由代码合成。

## 自己的项目

- `src/foliage/`：听雨园（tingyuyuan）的树木生成、叶簇图集、叶片/树皮材质和风，经 `games/rain-foliage` 移植。改动：风支持实例化。
- `src/core/`：驾驶内核（drive-core）0.14.4（9dd935a）的拷贝：车辆物理、驾驶层、碰撞、引擎和轮胎声、手柄、镜头、震动。
- `src/audio/`：半岛环线的声音底子，加上本作的电机声、环境声和近旁声源。
- `src/gt/skid.js`、`src/gt/rain.js`，以及 `src/modern.js` 里的水洼涟漪和车漆闪点：取自半岛环线 `app/src/render/` 的 `skid.js`、`rain.js`、`materials.js`、`paint.js`。

## 新增车辆模型

下列 18 份 GLB 原作在 Objaverse 1.0 归档中提供，元数据标注 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。游戏和车模库保留作者及作品链接。适配时拆分了轮组、灯组和材质，校准了尺寸、枢轴和驾驶视角，部分座舱按实测空间重建，网格按视距精简并重新编码。品牌和标识的权利不包含在模型许可说明中。

<!-- cars -->
| 原作 | 作者 | 游戏车型 |
| --- | --- | --- |
| [Mini Cooper S](https://sketchfab.com/3d-models/mini-cooper-s-b262744901a04cda823f17289d1a4847) | [cenobyte](https://sketchfab.com/cenobyte) | MINI Cooper S |
| [Alfa Romeo Giulia - 1965](https://sketchfab.com/3d-models/alfa-romeo-giulia-1965-ee5f8e442fc443b284d35c917671d144) | [Márcio Meireles](https://sketchfab.com/marciomeireles) | 阿尔法·罗密欧 Giulia Sprint |
| [FREE Lancia Delta HF Integrale evo 2](https://sketchfab.com/3d-models/free-lancia-delta-hf-integrale-evo-2-85614131e0dc4613a948472aaa935fc7) | [TARANTULA](https://sketchfab.com/begemot.988888) | 蓝旗亚 Delta Integrale |
| [Mazda RX-7](https://sketchfab.com/3d-models/mazda-rx-7-45cb02e634ed477a9a04bb19813443f2) | [wallon](https://sketchfab.com/realwallon) | 马自达 RX-7 FD |
| [Nissan 200SX Silvia S14](https://sketchfab.com/3d-models/nissan-200sx-silvia-s14-f2a917a924734a89a020e7f970e55e7c) | [Lexyc16](https://sketchfab.com/Lexyc16) | 日产 Silvia S14 |
| [Lancia Stratos HF - Rally - Alitalia Livery](https://sketchfab.com/3d-models/lancia-stratos-hf-rally-alitalia-livery-76dfbe905346419d817fa03d1e46e547) | [James Slater](https://sketchfab.com/JamesSlater) | 蓝旗亚 Stratos HF |
| [2011 Dacia (Renault) Duster](https://sketchfab.com/3d-models/2011-dacia-renault-duster-30bc2e09de66426bb67be72c95fa2476) | [razor24](https://sketchfab.com/razor24) | 达契亚 Duster 4×4 |
| [Honda Civic Type-R](https://sketchfab.com/3d-models/honda-civic-type-r-770a5c9b025449f59769d8cd27d915bb) | [shindedhirendra780](https://sketchfab.com/shindedhirendra780) | 本田 Civic Type R FK8 |
| [BMW M3 E46](https://sketchfab.com/3d-models/bmw-m3-e46-f1b00ff37d504629b10031da32bc7497) | [Márcio Meireles](https://sketchfab.com/marciomeireles) | 宝马 M3 E46 |
| [Mercedes-Benz A45 AMG 2018](https://sketchfab.com/3d-models/mercedes-benz-a45-amg-2018-9482f251f9c34a6e91d7777db5934cfc) | [Lexyc16](https://sketchfab.com/Lexyc16) | 梅赛德斯 AMG A 45 |
| [1976 F150 Long Wheel Base](https://sketchfab.com/3d-models/1976-f150-long-wheel-base-05f5971eb1c0478d943ef07dbe54ffc8) | [DJackson362](https://sketchfab.com/DJackson362) | 福特 F-150 长轴版 |
| [Jeep Wrangler (free)](https://sketchfab.com/3d-models/jeep-wrangler-free-4528c95e2c0c425585fc3a3f49f6bad9) | [3DFU_XXX](https://sketchfab.com/3DFU_XXX) | Jeep 牧马人 YJ |
| [Ferrari Testarossa](https://sketchfab.com/3d-models/ferrari-testarossa-82b38bec977044be82822ce598abafc6) | [Lexyc16](https://sketchfab.com/Lexyc16) | 法拉利 Testarossa |
| [Porsche 959](https://sketchfab.com/3d-models/porsche-959-0530aa8fa4b74427a71c961a5bdd7087) | [Alexios Apokaukos](https://sketchfab.com/Alexios_Apokaukos) | 保时捷 959 |
| [Audi R8 3D model](https://sketchfab.com/3d-models/audi-r8-3d-model-d999506c52cf4313aad5220f4af2da6c) | [IPfuentes](https://sketchfab.com/IPfuentes) | 奥迪 R8 V10 Plus |
| [Subaru Desert Racer Model and UVs](https://sketchfab.com/3d-models/subaru-desert-racer-model-and-uvs-6d1d24801203496292f6e9cd5550fc8a) | [xxooppi](https://sketchfab.com/xxooppi) | 斯巴鲁 Desert Racer |
| [Porsche 911 Turbo S 2020](https://sketchfab.com/3d-models/porsche-911-turbo-s-2020-68d8ef218d7e42adbd4425dc43629705) | [fewdd](https://sketchfab.com/zh.200.c) | 保时捷 911 Turbo S |
| [Dakar_Ecuador_2018](https://sketchfab.com/3d-models/dakar-ecuador-2018-d02fc474b9334159875e7f81a3f477d3) | [pachu007 / Pachurte](https://sketchfab.com/Pachurte) | 雪佛兰 Colorado Dakar |
<!-- /cars -->

## 新增声音

「环线」配乐由 Sound 为本作原创生成。探索曲包括《海岬公路》《午夜冰湖》《潮线》《天际线》《余火》，比赛曲包括《玄武岩》《风雪追光》《竞速》，另有《冲线》短曲。默认的海岸曲沿用半岛环线原有版本。

环境、风雨、路面、材质碰撞、落地、换挡、手刹与相机快门的录音素材由 Sound 生成。增压、冰面胎声和观众声使用驾驶内核随附的声音包。引擎与动力反馈实时合成。切片、循环、动态调整和转码流程见 `tools/pack-sound.py`。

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

- 熔岩网格 `src/world/lava-scans.js` 与烘焙图集 `public/tex/moss.webp` 使用 [Poly Haven CC0](https://polyhaven.com/license) 扫描模型。Kless Gyzen 的 [Rock Moss Set 01](https://polyhaven.com/a/rock_moss_set_01)、[Rock Moss Set 02](https://polyhaven.com/a/rock_moss_set_02)，Rico Cilliers 的 [Boulder 01](https://polyhaven.com/a/boulder_01)，Jenelle van Heerden 的 [Rock 09](https://polyhaven.com/a/rock_09)，以及 Greg Zaal 和 Jenelle van Heerden 的 [Namaqualand Boulders 01](https://polyhaven.com/a/namaqualand_boulders_01)。模型经重定向、减面、重新展 UV 和烘焙。图集的绒苔细节使用 ambientCG 的 [Moss 001](https://ambientcg.com/view?id=Moss001)（[CC0](https://docs.ambientcg.com/license/)）。
- 地表图集 `strata.webp` 使用 Poly Haven 的[草地](https://polyhaven.com/a/grass_ground)、[苔岩](https://polyhaven.com/a/mossy_rock)、[碎石](https://polyhaven.com/a/rocky_gravel)、[岩地](https://polyhaven.com/a/aerial_rocks_04)、[湿沙](https://polyhaven.com/a/damp_beach_sand)和[岩间草甸](https://polyhaven.com/a/aerial_grass_rock)扫描材质，按冰岛地貌重新着色，均为 [CC0](https://polyhaven.com/license)。
- 柏油、砂石路基、碎石和卵石使用 ambientCG 的 Asphalt015、Gravel043、Gravel040、Rocks006，均为 CC0。[柏油](https://ambientcg.com/a/Asphalt015) · [路基](https://ambientcg.com/a/Gravel043) · [碎石](https://ambientcg.com/a/Gravel040) · [卵石](https://ambientcg.com/a/Rocks006)
- 云层取自 Poly Haven 的 CC0 实拍全景，日照和大气散射由程序计算。[Sunflowers](https://polyhaven.com/a/sunflowers_puresky) · [Aristea Wreck](https://polyhaven.com/a/aristea_wreck_puresky) · [Scythian Tombs](https://polyhaven.com/a/scythian_tombs_puresky) · [Overcast Soil](https://polyhaven.com/a/overcast_soil_puresky)
- 维克镇目标图以本作驾驶截图为基础生成，保存在 `docs/art-direction/`，用于同机位美术对照。

`public/tex/rough-concrete.webp` 为 Poly Haven 的 [Rough Concrete](https://polyhaven.com/a/rough_concrete)（CC0）1K 漫反射扫描，转为 WebP，用于外墙砂浆和石基。

`public/tex/meadow-fescue.webp` 的两层细草与羽状草穗由 OpenAI ImageGen 生成，用于草甸植被图集。

# 第六期共同约定

先读 `docs/tasks/P-COMMON.md`（照旧有效，下面写的优先）、`AGENTS.md`、`docs/career.md`、`src/game/bus.js`。

三件事同时做：A 成就（`phase6a`）、B 高级车赛事（`phase6b`）、C 路遇（`phase6c`）。用户的原话是“做到极致”：宁可少一样，每样都要精。数量清单交齐但摸上去粗糙，算没做完。

## 谁管什么

| | 自己的文件 | 公用文件里只动 |
|---|---|---|
| A 成就 | `src/game/feats.js`、`src/shell/feats.js`、`feats.css`、`tools/feats-check.mjs` | `progress.js` 的徽章部分，`journal.js` 的旅途页，`liveries.js` 加涂装，首页放称号的一处 |
| B 高级赛 | `src/game/elite.js`、`elite.css`、`tools/elite-check.mjs` | `src/generated/events.js`（只追加）、`tools/m3-content.mjs`、`career.js` 的 `lockOf` 一带、赛事页和地图的筛选 |
| C 路遇 | `src/game/roam.js`、`roam-*.js`、`roam.css`、`tools/roam-check.mjs` | `journey.js` 的 `step` 里一处调用，`main.js` 里接画面和 api 的一处 |

- 互相只靠 `bus.js`，不互相 import。C 结束一次路遇发 `roam`；B 的比赛照旧发 `race`，`race.event.class` 是 A 或 S；A 只听。字段已经写在 `bus.js` 注释里，不改名。A 要用到 B、C 的东西时，数据里没有就让那几枚不显示，别报错。
- 存档字段：A 用 `p.feats`，C 用 `p.roam`，都已建好；B 沿用 `p.finishes`，另要的写进 `p.career`。老存档里这些字段可能没有。
- 驾驶时的话一律走 `screen.notify`；头一回讲解在 `src/game/guide.js` 的 `tips` 加一条，露面时机和前 30 分钟的节奏对得上（见 GDD「开局」），改完跑 `node tools/guide-check.mjs`。
- css 类名都带自己的前缀（`ft-`、`el-`、`rm-`）。上一期出过 `.gift` 重名、盖章页被弄乱的事。
- `replaceChildren`、`append` 遇到 null 会把字印出来，先过滤。
- 冰岛的事实（地名、传说、天气、动物）只写确定的；拿不准就不写。不写性别代词。不碰该系列的名字、商标、图标、音乐。

## 机器

三方共用 4 核。凡是开浏览器的命令，都用 `/tmp/claude-0/s/711231250027/scratchpad/browser.sh <命令>` 包起来（全机最多两个，会自己排队），外面再套 `timeout`。截图脚本复制 `/tmp/claude-0/s/711231250027/scratchpad/g.mjs` 到 `/tmp/claude-0/s/711231250027/scratchpad/<分支名>/` 再改，`DIST` 指自己的 `dist`。

## 交付

除 `P-COMMON.md` 写的以外：

- 手机 844×390、电脑 1440×900 都有截图，自己看过并改过至少一轮。报告里说清看出了什么、改了什么。
- 从玩家角度实际走完整个流程，不是只摆一个状态拍照；没走到的照实写。
- `locals-check`、`guide-check`、`week-check`、`p3-check`、`career-sim` 仍通过。
- 做完先提交，再合并本地分支 `claude/gameplay-ui`，重建、重查。结果写 `docs/tasks/P6A-RESULT.md`（B、C 类推）。

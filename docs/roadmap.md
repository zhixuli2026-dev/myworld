# MyWorld 产品优化点清单

> 来源：基于源码与产品视角的 review，按“对玩家体验/产品完整度的影响”排序。
> 状态：✅ 已完成 / 🔄 进行中 / ⏳ 待排期 / ❓ 待评估

---

## 已完成的优化

| # | 优化点 | 关键改动 | 状态 |
|---|--------|----------|------|
| 1 | **存档容量与可靠性** | `save.js` v2 格式 + `storage.js` IndexedDB 主存/localStorage 应急回退；`world.js` 只保存玩家改动的稀疏 diff；支持主世界/下界双维度存档；兼容 v1 旧存档迁移。 | ✅ |
| 2 | **新手引导 + 配方书** | `src/tutorial.js` 管理引导状态；`src/recipebook.js` 解析并自动填充配方；`src/ui.js` 渲染配方书面板与物品悬浮提示；`src/main.js` 接入欢迎界面、里程碑 toast 与首日目标条。 | ✅ |
| 3 | **光照感知刷怪 + 床跳过夜晚** | `world.getTotalLight` 综合天光与方块光；敌对生物只在有效光照 ≤7 处生成；新增 `bed` 方块/物品、配方、程序化纹理；右击床可跳过夜晚，白天/下界/附近有怪时阻止。 | ✅ |
| 4 | **游戏设置面板** | 新增 `src/settings.js` + `localStorage` 持久化；标题画面与游戏中 `Esc` 均可打开设置；支持渲染距离、鼠标灵敏度、主音量、FOV、调试信息、全屏切换；所有设置通过 `Settings.apply()` 实时生效。 | ✅ |
| 5 | **性能与帧率体验** | 打开任意 UI 面板时 `game.paused` 真正暂停世界模拟；`World.setBlockBulk` 批量处理爆炸破坏，按区块统一重算光照与重建网格；主循环每帧只调用一次 `getTarget()` 并复用；新增 F3 帧耗时统计。 | ✅ |
| 6 | **世界内容密度** | 新增主世界结构：地牢（苔石室+宝箱+刷怪笼）、废弃矿井（木板走廊+宝箱）、村庄（群系风格小屋+宝箱）；新增 `chest`/`mob_spawner`/`mossy_cobblestone` 方块、`chest_item` 物品与纹理；实现 tile-entity 存储、箱子 UI 面板、刷怪笼周期性刷怪；`save.js` 保存/加载 tile entity。 | ✅ |
| 7 | **生物 AI 与交互** | `src/entities.js` 引入轻量局部探测寻路（`bestMoveDir` / `openSide` / 缺口跳跃），敌对生物卡死明显减少；被动动物新增挤奶（牛+桶）、剪毛（羊+剪刀）、繁殖（同种动物吃对应食物生成婴儿并成长）；新增 `milk_bucket`/`shears`/`carrot`/`potato`/`beetroot` 物品与配方；新增 `test/interact.mjs` Playwright 用例。 | ✅ |
| 8 | **生存压力与成长曲线** | 新增 4 栏位护甲系统（头盔/胸甲/护腿/靴子）与 `defense/(defense+10)` 减伤；死亡时背包+护甲全部以 `ItemDrop` 散落在死亡点；扩展烹饪（生/熟鸡肉、生/熟羊肉、烤土豆、碗、甜菜汤）与熔炉配方；新增耕地、小麦/胡萝卜/土豆/甜菜作物生长与收获，支持锄耕地、种植、随机 tick 生长。`Inventory.serialize()` 兼容旧存档。 | ✅ |
| 9 | **移动端适配 + 传播能力** | 新增 `src/touch.js` 虚拟摇杆、视角拖拽、动作按钮、快捷栏切换；`index.html` 触控层 DOM 与移动端响应式样式；标题画面与设置面板支持复制种子、截图到剪贴板、每日挑战种子；新增 `public/manifest.json`/`icon.svg`/`sw.js` 提供 PWA 基础；`test/mobile.mjs` 覆盖传播与触控映射。 | ✅ |
| 10 | **性能优化包** | 主循环节流（HUD 脏标记、熔炉 10Hz、繁殖 0.5Hz、引导 2Hz、射线复用、掉落物磁吸向量复用）；实体分配削减与 `dispose.js`；繁殖/生成优化；`World.update` 硬预算；光照 `_unflood` 距离上限+头指针、天光列单次传播；红石传播短路+BFS 头指针；存档脏标记+diff 基线；粒子池化；刷怪笼独立索引与 10Hz 节流；新增 `test/perf-package.mjs`。 | ✅ |

---

## 待完成的优化点

### 高优先级（建议先做）

_当前高优先级已全部完成，下一步可从低优先级中选取。_

### 低优先级（覆盖与传播）

| # | 优化点 | 问题描述 | 建议方案 | 状态 |
|---|--------|----------|----------|------|
| 9 | **移动端与可访问性** | 无任何触控摇杆/虚拟按键；无字幕/音量/色盲支持。 | 检测触摸设备并显示虚拟摇杆；增加触屏挖掘/放置；提供字幕与音量开关。 | ✅ |
| 10 | **测试与工程质量** | E2E 硬编码 Edge 路径；缺少性能回归、存档兼容性、长时间稳定性测试。 | 浏览器路径可配置以支持 CI；增加跑图/存档不膨胀的稳定性测试。 | ✅ |
| 11 | **商业化 / 传播能力** | 无种子分享按钮、截图、PWA、成就、排行榜、多人联机。 | 已完成“复制种子/截图/PWA/每日挑战/成就/本地排行榜”；后续考虑多人联机。 | ✅ |
| 12 | **UI/UX polish** | 快捷栏缺少提示/反馈、tooltip 溢出、UI 无声、成就 emoji 图标、设置无重置、死亡画面单薄、移动端无背包入口。 | 快捷栏数字/高亮/tooltip/音效、成就 SVG 图标、设置重置、死亡统计、触控背包按钮、暂停提示可点击、toast 可访问性等。 | ✅ |

---

## 推荐实现顺序

1. **设置面板 + 性能优化**（已完成）
2. **世界内容密度 + 生物 AI**（已完成）
3. **生存压力与成长曲线**（已完成）
4. **移动端适配 + 传播能力**
5. **测试工程与 CI 化**

---

## 相关文件速查

- 存档：`src/save.js`、`src/storage.js`、`src/world/world.js`
- 引导/配方书：`src/tutorial.js`、`src/recipebook.js`、`src/ui.js`、`src/main.js`
- 刷怪/床：`src/main.js`、`src/world/world.js`、`src/blocks.js`、`src/textures.js`、`src/crafting.js`
- 设置/性能：`src/settings.js`、`src/ui.js`、`src/main.js`、`src/player.js`、`src/audio.js`、`src/world/world.js`
- 世界生成/内容：`src/world/worldgen.js`、`src/world/nethergen.js`
- 生物 AI：`src/entities.js`

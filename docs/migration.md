# MyWorld 项目迁移指南

> 适用于把当前 `D:\myworld` 项目整体迁移到另一台电脑，使用“直接拷贝文件夹”的方式。

---

## 1. 项目里到底有什么

| 内容 | 位置 | 是否随文件夹一起拷贝 |
|------|------|---------------------|
| 源代码、资源、测试、文档 | `D:\myworld` 下除 `node_modules`/`dist` 外的所有文件 | ✅ 必须拷贝 |
| 依赖包 | `node_modules` | ⚠️ 建议不拷贝，到目标机重新安装 |
| 构建产物 | `dist` | ❌ 不需要拷贝，可重新构建 |
| 游戏存档 | 浏览器 `IndexedDB` / `localStorage`，**不在项目文件夹内** | ⚠️ 需要单独迁移，见第 3 节 |

本项目是**纯前端单人体素游戏**（Vite + Three.js + Playwright），没有后端数据库，也没有本地文件形式的存档文件。

---

## 2. 迁移项目代码

### 推荐做法：不拷贝 `node_modules`

1. 在原电脑上，确认项目能正常运行：
   ```bash
   cd D:\myworld
   npm test
   npm run test:browser
   ```
2. 把 `D:\myworld` 文件夹复制到 U 盘 / 移动硬盘 / 局域网共享。
3. **删除拷贝出来的文件夹里的 `node_modules` 和 `dist`**（减小体积，避免跨平台二进制冲突）。
4. 把剩余文件夹复制到目标电脑，例如 `D:\myworld`。
5. 在目标电脑安装依赖：
   ```bash
   cd D:\myworld
   npm install
   ```
6. 验证：
   ```bash
   npm test
   npm run dev
   ```
   然后浏览器打开 `http://localhost:5173`（或终端提示的端口）。

### 如果一定要拷贝 `node_modules`

`node_modules` 里包含平台相关的二进制依赖（例如 `lightningcss`、`rolldown`、`playwright` 的 Windows 原生绑定）。

- **仅当两台电脑操作系统、CPU 架构、Node 版本完全一致时**（例如都是 Windows 10/11 x64 + Node 20+），直接拷贝才可能正常工作。
- 如果目标电脑报错 `Cannot find module`、`The module was compiled against a different Node version` 或 `bindings not found`，请直接删除 `node_modules` 和 `package-lock.json`，重新执行 `npm install`。

---

## 3. 迁移游戏存档（重要）

游戏存档保存在浏览器中，而不是项目文件夹里。迁移电脑后，只复制代码是**看不到旧存档**的。

当前存档机制（见 `src/storage.js`）：

- 主存储：`IndexedDB` → 数据库名 `myworld` → `saves` 表 → 键 `main`
- 应急回退：`localStorage` → 键 `myworld_save_v1`

### 方法 A：通过浏览器控制台导出/导入（推荐，最干净）

在原电脑浏览器里打开游戏，按 `F12` 进入 Console，粘贴并执行：

```js
// 导出存档为 JSON 文件
(async () => {
  const { loadRaw } = await import('/src/storage.js');
  const data = await loadRaw();
  if (!data) return alert('没有检测到存档');
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'myworld-save-' + Date.now() + '.json';
  a.click();
  URL.revokeObjectURL(a.href);
})();
```

会下载一个 `myworld-save-时间戳.json` 文件。

在目标电脑浏览器里打开游戏，按 `F12` 进入 Console，粘贴并执行：

```js
// 选择刚才下载的 JSON 文件并导入
(async () => {
  const { saveRaw } = await import('/src/storage.js');
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.onchange = async (e) => {
    const text = await e.target.files[0].text();
    const data = JSON.parse(text);
    await saveRaw(data);
    alert('存档已导入，刷新页面即可读取');
  };
  input.click();
})();
```

刷新页面后，旧存档即可读取。

### 方法 B：通过开发者工具手动复制

1. 原电脑打开游戏，按 `F12` → `Application`（或 `存储`）→ `IndexedDB` → `myworld` → `saves` → `main`。
2. 把 `data` 字段的完整 JSON 复制出来，保存为文本文件。
3. 目标电脑打开游戏，进入同样的开发者工具路径，把 JSON 粘贴回去；或者同样把 JSON 写入 `localStorage` 的 `myworld_save_v1` 键。

### 方法 C：复制整个浏览器用户数据目录（简单但粗暴）

会同时复制所有浏览器数据，仅适合整台电脑迁移或不想用开发者工具的情况。

- **Edge**：复制 `%LOCALAPPDATA%\Microsoft\Edge\User Data`
- **Chrome**：复制 `%LOCALAPPDATA%\Google\Chrome\User Data`
- **Firefox**：复制 `%APPDATA%\Mozilla\Firefox\Profiles`

把对应目录覆盖到目标电脑的相同位置，再打开浏览器即可。

---

## 4. 迁移 Claude Code 项目记忆（可选）

如果你在新电脑上继续使用 Claude Code 管理这个项目，并希望保留本项目的记忆与计划文件，可以一并复制：

```
C:\Users\<用户名>\.claude\projects\D--myworld\
```

其中包含 `memory\` 和计划文件。这部分不影响游戏运行，但能让 Claude Code 继续识别项目上下文。

---

## 5. 目标电脑环境要求

- **Node.js**：建议 LTS 版本（18.x 或更高）。
- **npm**：随 Node.js 一起安装即可。
- **浏览器**：支持 WebGL 的现代浏览器（Edge / Chrome / Firefox）。
- **操作系统**：Windows 10/11、macOS、Linux 均可；跨系统时务必重新 `npm install`。

---

## 6. 迁移后检查清单

- [ ] 项目文件夹已复制到目标电脑
- [ ] 已运行 `npm install`
- [ ] `npm test` 通过
- [ ] `npm run dev` 能正常打开游戏
- [ ] 需要旧存档时，已通过控制台导出/导入存档
- [ ] 游戏内能正常读取、保存世界

---

## 7. 常见问题

**Q：为什么拷贝了文件夹，游戏进度没了？**
A：进度存在浏览器里，不在项目文件夹里。请按第 3 节迁移存档。

**Q：目标电脑 `npm install` 很慢/失败？**
A：检查网络连接，或配置 npm 镜像源（如淘宝镜像、官方 registry）。

**Q：`npm run test:browser` 提示找不到浏览器？**
A：Playwright 需要安装浏览器二进制文件。可执行：
```bash
npx playwright install
```

**Q：两台电脑都想继续开发，如何同步进度？**
A：代码用 U 盘/网盘/Git 同步；存档用第 3 节的 JSON 导出/导入方法同步。

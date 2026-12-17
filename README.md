# 流明（Lumen）

一款所见即所得的桌面 Markdown 编辑器：你看到的排版，就是最终保存的 Markdown。没有预览分屏，没有杂乱的符号，只有文字与思路。

名字与图标的寓意见 [BRANDING.md](BRANDING.md)，完整功能清单见 [FEATURES.md](FEATURES.md)。

<img src="assets/icon.png" width="96" alt="流明图标">

![流明主界面](shots/01-welcome.png)

## 功能特性

- **实时渲染**：标题、加粗、斜体、删除线、行内代码、链接即写即得；在空段落输入 `# `、`- `、`1. `、`- [ ] `、`> `、```` ```js ```` 等 Markdown 语法会立即转换
- **富文本编辑**：任务列表（点击方框勾选）、表格（Tab 切换单元格、右键/浮动工具增删行列）、代码块、引用块、分割线与原生图片
- **源码模式**：按 `Ctrl + /` 随时在所见即所得与 Markdown 源码之间切换
- **文档大纲与工作区**：左侧边栏展示文档大纲；可打开文件夹作为工作区，新建、重命名、删除文件，点击即可打开
- **本地优先**：纯文本 `.md` 文件存储，粘贴或拖入的图片自动归档到与文档同名的 `.assets` 文件夹
- **导出**：一键导出为 PDF 或单文件 HTML（内嵌本地图片、样式内联，可直接分享）
- **主题与外观**：浅色 / 深色主题一键切换，无边框窗口与精致的标题栏按钮
- **其他**：字数与字符统计、未保存提醒、自动恢复上次打开的文件夹

| 工作区文件 | 深色主题 | 导出菜单 |
| --- | --- | --- |
| ![工作区](shots/12-files-sidebar.png) | ![深色主题](shots/13-files-dark.png) | ![导出](shots/17-export-menu.png) |

## 下载安装

前往本仓库的 [Releases](../../releases) 页面下载最新安装包。

### Windows

1. 下载 `Lumen-Setup-<版本号>.exe`
2. 双击运行，按向导选择安装位置（默认安装到当前用户目录，无需管理员权限）
3. 安装完成后会自动创建桌面快捷方式并启动流明

> 系统要求：Windows 10 / 11（64 位）。
>
> 当前安装包未进行代码签名，首次运行时 Windows SmartScreen 可能提示“Windows 已保护你的电脑”，点击“更多信息 → 仍要运行”即可。

### macOS

下载对应芯片的安装包：Apple Silicon（M 系列）用 `Lumen-<版本号>-arm64.dmg`，Intel 机型用 `Lumen-<版本号>-x64.dmg`。

1. 双击 dmg，把 **Lumen** 图标拖进 `Applications`（应用程序）
2. 首次打开会被 Gatekeeper 拦下，提示“无法验证开发者”——在应用程序里**右键点击 Lumen → 打开 → 再点“打开”**，之后即可正常双击启动
3. 若右键仍被拦，可在终端执行 `xattr -dr com.apple.quarantine /Applications/Lumen.app`

> 系统要求：macOS 12 及以上。
>
> 未做开发者签名与公证（需要 Apple 开发者账号），所以首次打开会有上面那一步提示，功能本身不受影响。
>
> macOS 上窗口左上角使用系统红绿灯按钮，快捷键一律用 `⌘`（如 `⌘S` 保存、`⌘B` 加粗）。

## 本地开发

需要 Node.js 18 及以上版本。

```bash
npm install      # 安装依赖
npm start        # 启动应用
npm test         # 运行 Markdown 解析/序列化单元测试
```

## 构建安装包

```bash
npm run pack     # 仅生成未打包的目录 dist/win-unpacked（调试用）
npm run dist     # 生成 Windows 安装包 dist/Lumen-Setup-<版本号>.exe
```

### macOS 安装包

electron-builder 只能在 macOS 上打 mac 包（`dmg` 需要系统的 `hdiutil`），在 Windows / Linux 上交叉构建是不支持的。两种方式：

**方式一：GitHub Actions 云端打包（不需要手上有 Mac）**

仓库里的 `.github/workflows/build-mac.yml` 会在 GitHub 的 macOS 机器上构建 `arm64` 与 `x64` 两个 dmg/zip，并自动追加到指定 Release。推送 `v*` 标签会自动触发；也可以在 Actions 页面手动运行 “构建 macOS 安装包”，填入要追加的 Release tag。

**方式二：在 Mac 上本地构建**

```bash
npm install
npm run dist:mac   # 产出 dist/Lumen-<版本号>-arm64.dmg、-x64.dmg 及对应 zip
```

如果下载 Electron 或 electron-builder 的构建资源（winCodeSign、NSIS 等）时网络超时，可使用国内镜像：

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ \
ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/ \
npm run dist
```

（Windows PowerShell 中请先分别执行 `$env:ELECTRON_MIRROR="..."` 与 `$env:ELECTRON_BUILDER_BINARIES_MIRROR="..."`，再运行 `npm run dist`。）

打包配置位于 `package.json` 的 `build` 字段，应用图标为 `assets/icon.ico`（方案 1E「丁达尔·窗隙斜光」，内含 256 / 128 / 64 / 48 / 32 / 16 六种尺寸，由 `scripts/make-icon.js` 生成）。

## 常用快捷键

| 操作 | 快捷键 |
| --- | --- |
| 新建 / 打开 / 打开文件夹 | `Ctrl + N` / `Ctrl + O` / `Ctrl + Alt + O` |
| 保存 / 另存为 | `Ctrl + S` / `Ctrl + Shift + S` |
| 导出为 PDF | `Ctrl + P` |
| 撤销 / 重做 | `Ctrl + Z` / `Ctrl + Y` |
| 加粗 / 斜体 / 删除线 / 行内代码 | `Ctrl + B` / `Ctrl + I` / `Ctrl + Shift + X` / `Ctrl + Shift + E` |
| 插入链接 | `Ctrl + K` |
| 正文 / 一至三级标题 | `Ctrl + 0` / `Ctrl + 1..3` |
| 代码块 / 引用 | `Ctrl + Shift + C` / `Ctrl + Shift + Q` |
| 表格 / 分割线 / 图片 | `Ctrl + T` / `Ctrl + Shift + H` / `Ctrl + Shift + I` |
| 切换源码模式 | `Ctrl + /` |
| 切换大纲 / 深色主题 | `Ctrl + Shift + O` / `Ctrl + Shift + D` |
| 缩放 | `Ctrl + Shift + =` / `-` / `0` |

## 项目结构

```
app/            渲染进程：index.html、编辑器 editor.js、Markdown 解析器 markdown.js、样式与主逻辑
assets/         应用图标（png / ico）
sample/         内置欢迎文档 welcome.md
main.js         Electron 主进程（窗口、菜单、文件读写、导出 PDF/HTML、图片归档）
preload.js      预加载脚本，向页面暴露 window.qmd
print.js        导出 PDF / HTML 用的模板与样式
test/           Markdown 解析与序列化单元测试
scripts/        图标生成、截图与自动化冒烟测试脚本
.github/        macOS 安装包的云端构建工作流
shots/          界面截图
```

## 技术栈

- [Electron](https://www.electronjs.org/) 45
- 原生 JavaScript / HTML / CSS，无前端框架
- 自研 Markdown 解析与序列化器（`app/markdown.js`）
- [electron-builder](https://www.electron.build/) 打包为 NSIS 安装包

## 许可证

[MIT](LICENSE)

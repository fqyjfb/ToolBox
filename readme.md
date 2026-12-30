# ToolBox

[![Version](https://img.shields.io/badge/version-4.0.1-blue.svg)](./docs/CHANGELOG.md)
[![License](https://img.shields.io/badge/license-MIT-green.svg)](#许可证)
[![文档核对](https://img.shields.io/badge/文档核对-2026--12--30-orange.svg)](#项目状态)

一个基于 Electron + React + TypeScript 构建的现代化桌面工具应用，集成多种实用工具和服务，支持插件扩展。

---

## 项目状态

> 最后核对时间：2026-12-30

- **当前版本**：v4.0.1（`package.json` 与更新日志一致）
- **最近版本提交**：2026-12-30（v4.0.1，手机端八套主题与 Web 端统一及滚动管线修复）
- **开发状态**：持续迭代中；本版本将手机端接入 Web 八套真实舞台与共享动画，并修复懒加载章节滚动同步问题，详见 [更新日志](./docs/CHANGELOG.md)
- **文档口径**：本 README 按上述时间点整理；更细粒度的历史变更以 [更新日志](./docs/CHANGELOG.md) 为准

---

## 功能特性

- **快速启动**：智能搜索、文件夹化桌面、悬浮球快捷入口
- **热点新闻**：聚合各大平台热点资讯，实时更新（头条、微博、抖音、知乎等）
- **网址导航**：便捷的网页导航服务，支持收藏管理
- **记事本**：本地文件系统笔记管理，支持文件夹、对话与 Markdown 块编辑器；头部「更多」菜单提供 PDF / HTML / TXT 三种导出
- **桌面便签 / 便签墙**：便签可钉住到 Windows 桌面层（`Win+D` 后仍可见、不遮挡应用窗口），支持拖拽缩放、多屏坐标裁剪、编辑冲突提示与保存失败草稿兜底，最多钉住 50 张
- **提醒与打卡**：定时提醒与重复规则、提醒弹窗、连续打卡与云端签到状态同步
- **浮动窗口**：桌面悬浮球「小橘」桌宠 + AI 对话面板，支持双击唤起、流式输出、存笔记/存待办/存便签；气泡联动卡片（待办概览、天气、打卡、中转站临期等），拖拽收件箱；对话历史支持预览末条回复
- **翻译**：在线翻译 / AI 翻译双引擎，划词翻译弹窗与历史记录（可查看历史译文）
- **邮箱插件**：聚合邮箱账号，支持 IMAP 收取 / SMTP 发送、新邮件订阅与验证码识别
- **边缘吸附与停靠**：窗口贴紧工作区左/右/顶部自动吸附折叠，鼠标移到边缘或切回时展开，不占任务栏
- **应用锁**：锁定时自动冻结配置的外部应用、叠加遮罩；支持锁定期间捕获新启动应用、异常退出自动恢复、PowerShell 降级
- **命令面板 / 划词工具条**：全局 `Ctrl+Shift+P` 唤起命令面板（截图问答、划词取词、首页、快启动、书签导航入口）；基于 `selection-hook` 的取词支持 Windows UIA / macOS AX / Linux AT-SPI；页面 / 预览弹窗框选文字浮出划词条（复制 / 翻译 / 转待办 / 转笔记 / 问 AI）
- **插件中心**：浏览、安装和管理第三方插件，持续扩展工具能力（截图、OCR、AI 助手、日历、文件管理、S3 云盘等）
- **工具箱**：34 款实用工具（以 `src/constants/tools.ts` 为准）
  - 效率工具：待办事项、备忘录、便签、记事本、定时提醒、快捷回复、云剪贴板、账号管理
  - 开发工具：JSON 格式化、URL 编码/解码、哈希生成、正则测试、SQL 压缩、HTML 转文本、HEX 编解码、CSV/JSON 互转、Meta 标签生成
  - 转换工具：大小写转换、时间戳转换
  - 实用工具：天气、翻译、汇率换算、二维码生成、IP 信息查询、区号查询、Emoji 清理器、OCR 文字识别（插件版）
  - AI 工具：调色板（AI 助手和字体生成器已迁移为插件）
  - 离线工具：本地文件离线运行，无需网络连接
  - 其他工具：文本去重、URL 解析器、站点地图生成
- **密码锁定**：支持通过 `Ctrl+L` 快捷键锁定/解锁应用，自动锁定功能
- **管理控制台**：网址管理、用户管理、工具管理、数据库管理、导航管理（需管理员权限）
- **系统设置**：主题配置（莫兰迪浅 / 护眼绿 / 深夜蓝 + 自定义）、存储管理、快捷键、日志监控、同步设置、应用锁、AI 与翻译配置
- **面包屑导航**：顶部导航栏显示当前位置路径，支持点击返回上级页面
- **最近使用**：自动记录最近访问的工具，最多保留 10 条记录
- **本地/云端双模式**：支持 SQLite 本地存储与 Supabase 云端存储切换，离线优先架构，离线期间增删改记入待补偿队列
- **S3 文件管理**：支持阿里云 OSS、腾讯云 COS、AWS S3 等对象存储服务
- **多平台支持**：桌面端（Electron 42）、Web 端、移动端三端适配
- **性能优化**：主窗口隐藏 30s 后开启后台节流；全部窗口隐藏 60s 执行渲染层 + 主进程 GC（默认开启、10min 限流、前后记录 `getAppMetrics` 摘要）；悬浮球穿透判定从 250ms 轮询改为事件驱动 + 800ms 看门狗；桌宠空闲 5s 暂停循环动画；常驻预加载从 4 页缩为 2 页 + 意图预加载；锁屏 5 分钟后对非编辑态窗口深度休眠，解锁后按快照恢复

---

## 应用截图

![应用首页](./docs/1.png)

![插件商店](./docs/2.png)

---

## 技术栈

| 分类   | 技术             | 版本            |
| ---- | -------------- | ------------- |
| 框架   | React          | 19.x          |
| 语言   | TypeScript     | 6.x           |
| 构建工具 | Vite           | 5.x           |
| 桌面框架 | Electron       | 42.x          |
| 状态管理 | Zustand        | 5.x           |
| 数据获取 | TanStack Query | 5.x           |
| 样式   | TailwindCSS    | 3.x           |
| 图标   | Lucide React   | 1.x           |
| 拖拽   | @dnd-kit core / sortable | 6.x / 10.x |
| 数据库  | SQLite（sql.js）/ Supabase | - / -   |
| 编辑器  | 自研块编辑器（markdown-it + dompurify） | -   |
| 划词   | selection-hook | 2.x           |
| OCR   | rapidocr-node  | 0.x           |
| 邮箱   | imapflow / nodemailer / mailparser | - |
| 提醒   | rrule          | 2.x           |

---

## 快速开始

### 环境要求

- Node.js >= 20.x
- pnpm >= 8.x（推荐）或 npm >= 9.x
- Git
- （可选）插件依赖（某些插件可能需要 Python）

### 安装依赖

```bash
pnpm install
```

### 开发模式

```bash
pnpm dev              # 启动 Vite 开发服务器
pnpm dev:electron     # 启动 Electron 模式开发服务器
pnpm electron:dev     # 启动 Electron 开发模式
```

### 构建生产版本

```bash
pnpm build            # 构建前端生产版本
pnpm electron:build   # 构建桌面应用安装包
```

---

## 可用命令

| 命令                    | 描述                  |
| --------------------- | ------------------- |
| `pnpm dev`            | 启动 Vite 开发服务器       |
| `pnpm dev:electron`   | 启动 Electron 模式开发服务器 |
| `pnpm build`          | 构建前端生产版本            |
| `pnpm preview`        | 预览构建结果              |
| `pnpm lint`           | ESLint 代码检查         |
| `pnpm electron:dev`   | 启动 Electron 开发模式    |
| `pnpm electron:build` | 构建 Electron 安装包     |
| `pnpm generate-icons` | 生成图标数据              |

---

## 项目结构

```
ToolBox/
├── electron/           # Electron 主进程
│   ├── window/         # 窗口管理（主窗口、浮动窗口、锁定窗口、托盘）
│   ├── services/       # 后端服务（笔记服务、插件服务）
│   ├── ipc/            # IPC 通信（文件管理、插件）
│   ├── lib/            # 工具库（配置、图标数据、快捷键管理）
│   ├── logs/           # 日志服务
│   ├── main.cjs        # 主入口文件
│   └── preload.cjs     # 预加载脚本
├── public/             # 静态资源（图标、图片、工具资源）
├── src/                # 前端源码
│   ├── components/     # 通用组件（布局、表单、UI、图标）
│   ├── pages/          # 页面组件（桌面、移动端、Web、工具页、管理后台）
│   ├── services/       # 服务层（API、数据访问、缓存）
│   ├── store/          # 状态管理（Auth、Theme、Toast 等）
│   ├── hooks/          # 自定义 Hooks
│   ├── types/          # TypeScript 类型定义
│   ├── utils/          # 工具函数
│   ├── config/         # 配置文件（路由、常量）
│   └── styles/         # 全局样式
├── scripts/            # 脚本工具
├── plugins-store/      # 插件仓库
├── docs/               # 文档目录
└── readme.md           # 项目说明
```

---

## 文档

| 文档 | 说明 |
| --- | --- |
| [更新日志](docs/CHANGELOG.md) | 版本更新记录 |
| [贡献指南](docs/CONTRIBUTING.md) | 代码贡献规范 |
| [配置说明](docs/CONFIGURATION.md) | 环境配置指南 |
| [设计规则](docs/DESIGN_RULES.md) | 功能拓展开发规范 |

---

## 许可证

MIT License

# Qings

Qings 是一款面向轻小说作者的写作工作台。从梳理剧情、写章节到回头修稿，正文、剧情草图和创作笔记都放在同一个项目里。

写到新一章时，你可以把选中的段落交给 AI 助手，请它查查前文的伏笔，或对照剧情草图推敲这一段怎么接。助手每轮都会读项目的常驻简报，也可以按需查阅文稿和设定。如果它修改了文件，你可以在对话里查看改动前后的对照。

- **写正文**：用 Markdown 编辑和组织章节，在项目内搜索前文。
- **排剧情**：用草图记录事件、人物行动和伏笔，再按剧情顺序串成一条链。
- **积累创作上下文**：用长期记忆保存写作偏好和重要线索，用 Skills 保存可反复调用的写作方法。

## 安装

从 [最新发布](https://github.com/aurshine/Qings/releases/latest) 的 Assets 下载 `Qings-<版本>-Setup.exe`。日常构建可在 **Actions → Windows build** 的成功运行中下载 `Qings-Windows-x64`，解压后运行安装程序。

## 本地开发

使用满足 `package.json` 要求的 Node.js 版本。

```powershell
npm ci
npm run dev
```

## 从源码打包 Windows 安装程序

使用 Windows 上的普通 PowerShell，准备 Node.js 24、.NET 10 SDK 和 .NET 8 Runtime。可以用 WinGet 安装 .NET：

```powershell
winget install --exact --id Microsoft.DotNet.SDK.10
winget install --exact --id Microsoft.DotNet.Runtime.8
```

安装后重新打开 PowerShell，在克隆的仓库根目录执行：

```powershell
npm ci
npm run setup:packaging
npm run dist:win
```

`setup:packaging` 还原仓库锁定版本的 Velopack。安装包位于 `dist/releases/<版本>/Qings-<版本>-Setup.exe`。重打同一版本前，先移走已有的 `dist/releases/<版本>/` 目录。

模块入口见 [开发索引](docs/development-index.md)。开发、验证和打包命令见 [脚本使用指南](docs/scripts-guide.md)，正式发布与客户端更新见 [打包设计](docs/packaging-design.md)。

MIT 许可证见 [LICENSE](LICENSE)。

# Fresh Notes 工程备份

这里是唯一需要编辑和保留的工程源码。旁边的 `..\release` 是生成的便携发布目录，不要直接修改其中的文件。

## 环境

- Windows 10/11 x64
- Node.js 20 或更新版本
- npm（随 Node.js 安装）

首次构建或依赖更新后，在本目录运行：

```powershell
npm ci
```

## 测试

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\test.ps1
```

测试脚本使用 Node 自带的测试运行器，任意测试失败都会返回非零退出码。

## 生成发布包

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\pack.ps1
```

构建会依次重新生成图标预览和多尺寸 ICO、执行测试、从 `node_modules\electron\dist` 创建全新的临时发布目录、复制运行时源码和 `koffi` 原生依赖、核对文件哈希，最后才替换 `..\release`。旧发布目录不会被用作构建模板；构建中途失败时会保留原发布目录。

构建还会使用 `tools\rcedit-x64.exe` 将本项目图标和版本信息写入 exe。该工具固定为 rcedit 5.0.2，构建前会校验 SHA-256；许可证位于 `tools\RCEDIT-LICENSE.txt`。

发布完成后，将整个 `..\release` 文件夹交付给用户。启动文件是 `..\release\fresh-notes.exe`。

`sync.ps1` 仅为旧用法保留，现在与 `pack.ps1` 执行相同的完整构建。

`make-icon-preview.ps1` 用于生成没有白色外框的图标预览；`make-ico.ps1` 则从它生成多尺寸 `icon.ico`。两个文件都会由 `pack.ps1` 自动更新，`test.ps1` 会检查生成结果与工程文件一致。

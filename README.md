# DSH 插件集合

我自己在用的 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）插件。每个插件都是独立可安装的 bundle，只写 DSH 的扩展点，不改 DSH 源码。

## 插件列表

| 插件 | 说明 |
|---|---|
| [`turn-wheel-navigator`](plugins/turn-wheel-navigator/) | 在对话内容**左侧**悬浮一条轮次轨道：滚轮逐轮切换、点击跳转、悬停预览，并把你这一轮的提问对齐到视口顶部。 |

## 安装

### 方式一：直接从 GitHub 装（推荐）

装某个子目录里的插件，spec 要带 `#path:/`：

```bash
pnpm add "github:Nineyears/dsh-plugins#path:/plugins/turn-wheel-navigator"
```

让 Agent 装，就是把这个 spec 交给 `plugin_manager install_bundle`（DSH 支持 `github:user/repo` 形式的 git spec）。已实测：装完 `node_modules/dsh-turn-wheel-navigator/` 里是完整插件（`package.json`、`client.js`、`cordis.patch.yml`、locale、icon 都在）。

### 方式二：克隆后指向子目录

```bash
git clone https://github.com/Nineyears/dsh-plugins.git ~/dsh-plugins
```

然后在 DSH 的 `Plugins` 里添加 `~/dsh-plugins/plugins/turn-wheel-navigator`，或：

```
plugin_manager install_bundle target="/Users/<你>/dsh-plugins/plugins/turn-wheel-navigator"
```

> 两条注意：本地安装要求**绝对路径**；路径要指向**插件自己的目录**（含 `package.json`），不是仓库根。

## 每个插件的结构

```
plugins/<name>/
├── package.json         # 声明 dsh.bundle.patch / dsh.client
├── cordis.patch.yml     # 插入插件行
├── index.js             # Host 半边
├── client.js            # 浏览器半边（Web 插件才有）
├── locale/{zh,en}.json  # 插件市场显示的名称与说明
├── icon.svg             # 插件图标
└── README.md            # 用法、限制、验证情况
```

## 关于兼容性

这些插件面向 DSH 0.2.x。Web 插件依赖宿主公开的 slot 与 DOM 约定，DSH 若改动这些约定，对应插件需要同步更新——每个插件的 README 里写了它具体依赖了哪些。

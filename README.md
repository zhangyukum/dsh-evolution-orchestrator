# dsh-evolution-orchestrator · 自进化总控桥

**把体系体检/自检/验收/自治告警/自主决策里的红项，自动变成任务栏里的 `[自进化]` 标红任务；修复后复验红项消除，任务自动打钩销项——让“发现红项 → 挂账攻坚 → 复验销项”不再靠人口头串。**

> Self-evolution orchestrator bridge for DeepSeek Harness (DSH): scan configurable system-health reports for red items, auto-create/update red-dot `[self-evolution]` tasks in the taskbar ledger (deduped), and auto-close them once re-verification shows the red items are gone.

## 它解决什么

- 体系报告出了红项，但没人挂到任务栏 → AI 不知道、用户看不见、一拖再拖。
- 红项修好了，任务栏里的旧任务还挂着 → 重复干活或永远“未完成”。
- 手动挂账容易重复建任务、复现时又找不到原记录。

本插件做 **红项 → 任务栏红点任务 → 自动复验销项** 的确定性桥接（只读报告 + 写任务栏账本，不改阈值、不自动下单、不删文件）。

## 4 个工具

| 工具 | 作用 |
|---|---|
| `evo_scan` | 读取配置的报告源，解析当前红项清单与证据（只读，不改任务） |
| `evo_sync` | 扫描红项并在任务栏生成/更新 `[自进化]` 标红任务（按 `evoKey` 去重；已完成任务红项重现会重开；`paused` 任务保持等您意见） |
| `evo_recheck` | 复扫红项，把红项已消除的 `[自进化]` 任务自动打钩销项（只隐藏不删除） |
| `evo_status` | 查看数据目录、任务栏目录、来源数、定时间隔、最近扫描红项数、`[自进化]` 任务统计 |

系统提示同时注入“自进化总控桥规则”，提醒 AI 先 `evo_scan` 再 `evo_sync`，修复后 `evo_recheck`，不得把未消除红项手动标完成。

## 安装

```bash
dsh plugin --profile <你的profile> add dsh-evolution-orchestrator
```
或从 GitHub Release / npm 安装；本地目录可在 DSH 插件页添加。

## 配置（首次自动生成）

数据目录默认 `~/.dsh/evolution-orchestrator/`（可用配置 `dataDir` 或环境变量 `DSH_EVO_DIR` 覆盖）；首次启动自动生成 `config.json`：

```json
{
  "taskbarDir": "~/.dsh/taskbar-reminder",
  "intervalMin": 0,
  "defaultType": "command",
  "sources": [
    { "name": "地基", "type": "foundation", "path": "<你的报告路径>\\_地基体检_最新.md" },
    { "name": "自检", "type": "selfcheck", "path": "<你的报告路径>\\系统自检_最新.md" },
    { "name": "每日验收", "type": "daily_board", "path": "<你的报告路径>\\_每日验收单_最新.md" },
    { "name": "自治告警", "type": "alerts", "path": "<你的告警文件路径>\\alerts.md" },
    { "name": "自主决策", "type": "decision", "path": "<你的报告路径>\\_自主决策_最新.md" }
  ]
}
```

- `taskbarDir`：任务栏插件数据目录（默认 `~/.dsh/taskbar-reminder`，读写的账本文件为 `tasks.json`）。
- `sources[]` 支持类型：`foundation`（地基体检红项）、`selfcheck`（系统自检 FAIL）、`daily_board`（每日验收单红行）、`alerts`（自治告警非空行）、`decision`（自主决策复验“仍红”）；文件缺失会跳过并在 `evo_scan` 输出警告，不中断。
- `intervalMin`：大于 0 时启用后台定时周期（分钟）自动执行 scan→sync→recheck，日志写 `cycles.jsonl`；默认 0 关闭，由 AI 或您手动触发。
- `defaultType`：新建任务类型，默认 `command`。

## 快速开始

1. 把你要监控的报告源填入 `~/.dsh/evolution-orchestrator/config.json` 的 `sources`。
2. 调用 `evo_scan` 看当前红项清单；调用 `evo_sync` 自动挂到任务栏。
3. 修复红项后调用 `evo_recheck`，已消除的红项对应任务自动销项（`status=done` 隐藏，记录保留）。
4. 需要全自动可在配置里设 `"intervalMin": 15`。

## 安全与隐私

- 纯本地零依赖：无网络请求、无遥测、无账号、无密钥。
- 只读取配置指定的报告文件；只写任务栏 `tasks.json`（保留原有任务、不删除任何任务）。
- 不自动下单、不改生产阈值；不自动执行修复动作。
- 任务栏中由本插件创建的任务带 `evoKey` / `evoSource` 字段，便于识别与去重；`paused` 任务不会被擅自关闭。

## 升级

- 语义化版本；每次发版 GitHub Release `dsh-evolution-orchestrator-<version>.tgz` 与 npm 同步。
- 升级前备份 `~/.dsh/evolution-orchestrator/` 与任务栏 `tasks.json`；数据向后兼容（config 只增字段，任务额外字段不影响任务栏插件）。
- 升级后自检：`node --check index.js`、`node smoke_test.mjs` 应全通过，并确认 4 个 `evo_*` 工具在位。

## 兼容与边界

- DSH `>=0.4.0-rc.1 <0.5.0-0`，Node ≥18；已在本机 DSH 0.4.0-rc.1 联调任务栏 `dsh-taskbar-reminder`。
- 本插件**依赖** `dsh-taskbar-reminder` 的任务栏数据文件格式（同为 `tasks.json`）；未安装任务栏插件时仍可独立扫描报告并创建标准任务栏数据文件，但界面展示需任务栏插件。
- 解析器针对常见报告格式做了容错；若您的报告格式不同，可扩展 `index.js` 的 `parseSource` 或改为 `alerts` 类型逐行告警。
- 本插件只负责“红项→任务→复验销项”的桥接，不代替 `dsh-autonomy-core` 的定时调度/产物验收，也不代替 AI 真正修复红项。

MIT License © 2026 煜坤仁兄

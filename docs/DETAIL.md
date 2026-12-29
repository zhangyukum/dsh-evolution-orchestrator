# 自进化总控桥（dsh-evolution-orchestrator）

**使命：补上“体系红项 → 任务栏红点任务 → AI 攻坚 → 复验销项”之间的自动桥。**

## 工作流

1. `evo_scan`：读取 `config.json` 的 `sources[]`，解析每份报告的红项，输出带来源证据的红项清单（同时写 `scan_latest.json`）。
2. `evo_sync`：把当前红项同步进任务栏账本 `tasks.json`：
   - 新红项 → 新建 `[自进化] ...` 任务，`red=true`，带 `evoKey`（=报告类型+红项标题）与 `evoSource`；
   - 已有同 `evoKey` 任务 → 不重复建；若该任务已 `done` 则重开并标红；若 `paused` 则保持等用户意见；
   - 不覆盖原有任务；如任务栏无 `activeTaskId` 则把第一个自进化任务设为当前。
3. `evo_recheck`：再次扫描；`evoKey` 已不在当前红项中的 `open` 任务自动改 `done`、`red=false`、`lastProgress=自进化复验：红项已消除，自动销项`；记录保留可回看恢复。
4. 可选 `intervalMin>0`：后台定时执行 scan→sync→recheck，写 `cycles.jsonl`；`_plugin_heartbeat.log` 记 apply/工具/定时心跳。

## 报告类型解析约定

| type | 红项判定 |
|---|---|
| `foundation` | 报告非“判定：✅ 全过/红 0/共”时，取 `## 红项` 下每条 `- ...`；无该节但含“有红/❌”时记一条总红项 |
| `selfcheck` | 首行 `FAIL=N`，N>0 时取 `## 判红清单（FAIL）` 每条 `- 名称 ｜ ...`（取名称作 key） |
| `daily_board` | 非“总判定：✅ 全过/红 0/共”时，取含 `❌` 的表格行，首列数字则取第二列为标题 |
| `alerts` | 非空、非 `#`/`>`/`---`/代码块行逐行作为告警红项 |
| `decision` | `_自主决策_最新.md` 复验行匹配 `红项 A → B ... 仍红` 且 B>0 时记一条 |

## 配置与数据

- 数据目录默认 `~/.dsh/evolution-orchestrator/`，`config.json` 首次启动自动生成（空 `sources`，不会误造任务）。
- 写入文件：`scan_latest.json`（最近扫描）、`cycles.jsonl`（定时周期日志，仅 intervalMin>0）、`_plugin_heartbeat.log`。
- 任务栏账本：`taskbarDir/tasks.json`（默认 `~/.dsh/taskbar-reminder/tasks.json`）。
- 写任务栏采用临时文件+rename 原子替换；保留原有任务与额外字段。

## 边界

- 只读报告、写任务栏，不修改被监控报告、不执行任何修复或交易动作、不改生产阈值。
- `paused` 的 `[自进化]` 任务不自动销项/重开，保留等用户意见；`done` 任务仅被红项重现时重开。
- 若任务栏插件同时写 `tasks.json`，极短时间内可能互相覆盖（两者读写窗口很短）；本插件与任务栏插件均用原子写降低风险，建议 `intervalMin` 不要过小（默认关闭或 15 分钟）。

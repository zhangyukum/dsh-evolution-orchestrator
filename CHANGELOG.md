# Changelog

## 1.0.0 — 2026-12-29

- First local release (self-use closed-loop verified; market publishing pending confirmation).
- 4 tools: `evo_scan`, `evo_sync`, `evo_recheck`, `evo_status`.
- Configurable report sources (`foundation`, `selfcheck`, `daily_board`, `alerts`, `decision`) via `~/.dsh/evolution-orchestrator/config.json`.
- Auto-creates/updates red-dot `[自进化]` tasks in the taskbar ledger with `evoKey` dedupe; auto-closes them when red items disappear; reopens on recurrence; keeps paused tasks waiting for user.
- Optional periodic cycle (`intervalMin > 0`) with zero network and no credentials.

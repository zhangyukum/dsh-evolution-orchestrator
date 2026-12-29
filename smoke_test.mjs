// smoke_test.mjs — mock ctx smoke for dsh-evolution-orchestrator
import { apply, loadConfig, readTaskbar } from './index.js'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const WS = resolve(__dirname, '..', '..')
const tmp = mkdtempSync(join(WS, '_tmp_evo_smoke_'))
const dataDir = join(tmp, 'evo')
const taskbarDir = join(tmp, 'taskbar')
const reports = join(tmp, 'reports')
mkdirSync(dataDir, { recursive: true }); mkdirSync(taskbarDir, { recursive: true }); mkdirSync(reports, { recursive: true })
let pass = 0, fail = 0
const chk = (name, cond, detail = '') => { if (cond) { pass++; console.log('PASS ' + name + ' ' + detail) } else { fail++; console.log('FAIL ' + name + ' ' + detail) } }

const F = {
  foundation: join(reports, 'foundation.md'),
  selfcheck: join(reports, 'selfcheck.md'),
  daily: join(reports, 'daily.md'),
  alerts: join(reports, 'alerts.md'),
  decision: join(reports, 'decision.md'),
}
const writeFixtures = (red) => {
  writeFileSync(F.foundation, red
    ? '**判定：❌ 有红**（红 1 / 共 11）\n\n## 红项\n- DSH进程≤12\n'
    : '**判定：✅ 全过**（红 0 / 共 11）\n\n## 红项\n', 'utf8')
  writeFileSync(F.selfcheck, red
    ? '自检时间=2026-12-29 03:00:00 ｜ PASS=16 ｜ FAIL=1 ｜ MISSING=0\n\n## 判红清单（FAIL）\n\n- 地基 ｜ 地基体检有红\n'
    : '自检时间=2026-12-29 03:00:00 ｜ PASS=17 ｜ FAIL=0 ｜ MISSING=0\n', 'utf8')
  writeFileSync(F.daily, red
    ? '**总判定：❌ 有红**（红 1 / 共 14）\n\n| # | 项 | 判定 | 结果 | 证据 |\n|---|---|---|---|---|\n| 8 | 地基体检 | ❌ | 红 1/共 11 | _地基体检_最新.md |\n'
    : '**总判定：✅ 全过**（红 0 / 共 14）\n', 'utf8')
  writeFileSync(F.alerts, red ? '# 告警\n- 磁盘告警 test\n' : '# 告警\n', 'utf8')
  writeFileSync(F.decision, red
    ? '| 复验 | 红项 1 → 1（仍红） |\n'
    : '| 复验 | 红项 0 → 0（无红） |\n', 'utf8')
}
writeFixtures(true)

// initial taskbar with an existing task
writeFileSync(join(taskbarDir, 'tasks.json'), JSON.stringify({
  version: 1, seq: 1, mode: 'one_by_one', activeTaskId: 't0001', rrIndex: 0,
  tasks: [{ id: 't0001', title: '原有任务', type: 'requirement', sessionId: null, originSessionId: null, sessions: [], source: 'user', status: 'open', red: false, createdAt: '2026-12-28T18:00:00.000Z', updatedAt: '2026-12-28T18:00:00.000Z', attempts: 0, fails: 0, lastProgress: '', doneAt: null, pausedAt: null, pauseReason: '' }],
}, null, 2), 'utf8')

writeFileSync(join(dataDir, 'config.json'), JSON.stringify({
  taskbarDir, intervalMin: 0, defaultType: 'command',
  sources: [
    { name: '地基', type: 'foundation', path: F.foundation },
    { name: '自检', type: 'selfcheck', path: F.selfcheck },
    { name: '每日验收', type: 'daily_board', path: F.daily },
    { name: '自治告警', type: 'alerts', path: F.alerts },
    { name: '自主决策', type: 'decision', path: F.decision },
    { name: '缺文件', type: 'alerts', path: join(reports, 'missing.md') },
  ],
}, null, 2), 'utf8')

const tools = new Map(); let promptText = ''
const ctx = {
  systemPrompt: { section(o) { promptText = String(o && o.text || '') } },
  tools: { register(t) { tools.set(t.name, t) } },
  effect() {},
}
apply(ctx, { dataDir })
chk('4 tools registered', tools.size === 4 && [...tools.keys()].sort().join(',') === 'evo_recheck,evo_scan,evo_status,evo_sync', [...tools.keys()].join(','))
chk('system prompt section injected', promptText.includes('evo_scan') && promptText.includes('evo_recheck'))
chk('heartbeat log written', existsSync(join(dataDir, '_plugin_heartbeat.log')) && readFileSync(join(dataDir, '_plugin_heartbeat.log'), 'utf8').includes('OK apply done'))

const run = async (n, a = {}) => String((await tools.get(n).execute(a)).result)

const scan1 = await run('evo_scan')
chk('scan finds 5 red items', scan1.includes('红项 5 项'), scan1.split('\n')[0])
chk('scan warns missing file but continues', scan1.includes('警告') && scan1.includes('missing.md'))
chk('scan writes scan_latest.json', existsSync(join(dataDir, 'scan_latest.json')) && JSON.parse(readFileSync(join(dataDir, 'scan_latest.json'), 'utf8')).count === 5)

const sync1 = await run('evo_sync')
let st = readTaskbar(taskbarDir)
chk('sync adds 5 evo tasks preserving existing', st.tasks.length === 6 && st.tasks.filter(t => t.evoKey).length === 5, `total=${st.tasks.length} evo=${st.tasks.filter(t => t.evoKey).length}`)
chk('sync tasks are red+open and keyed', st.tasks.filter(t => t.evoKey).every(t => t.red === true && t.status === 'open' && t.title.startsWith('[自进化] ')))
chk('existing task untouched', st.tasks[0].title === '原有任务' && !st.tasks[0].evoKey)
chk('sync result counts 5 added', sync1.includes('新增任务 5'))

const sync2 = await run('evo_sync')
st = readTaskbar(taskbarDir)
chk('second sync dedupes (no duplicates)', st.tasks.length === 6 && sync2.includes('新增任务 0') && sync2.includes('重开 0'))

// status reflects tracked tasks
const stt = await run('evo_status')
chk('status shows 5 evo tasks', stt.includes('[自进化]任务=5') && stt.includes('来源=6'))

// pause one evo task (simulate user pause) — must not be auto-closed/reopened
const pausedKey = st.tasks.find(t => t.evoKey).evoKey
st.tasks.find(t => t.evoKey === pausedKey).status = 'paused'
writeFileSync(join(taskbarDir, 'tasks.json'), JSON.stringify(st, null, 2), 'utf8')

writeFixtures(false)
const recheck1 = await run('evo_recheck')
st = readTaskbar(taskbarDir)
const evoTasks = st.tasks.filter(t => t.evoKey)
chk('recheck closes 4 open evo tasks when red gone', recheck1.includes('自动销项 4') && evoTasks.filter(t => t.status === 'done').length === 4, `closed=${evoTasks.filter(t => t.status === 'done').length}`)
chk('done tasks hidden flags red=false + doneAt', evoTasks.filter(t => t.status === 'done').every(t => t.red === false && t.doneAt && t.lastProgress.includes('自动销项')))
chk('paused evo task is preserved', evoTasks.filter(t => t.status === 'paused').length === 1 && st.tasks.length === 6)
chk('existing task still untouched after recheck', st.tasks.find(t => t.id === 't0001').status === 'open' && st.tasks.find(t => t.id === 't0001').title === '原有任务')

// red recurrence reopens same task, no duplicate
writeFixtures(true)
const sync3 = await run('evo_sync')
st = readTaskbar(taskbarDir)
const evo2 = st.tasks.filter(t => t.evoKey)
chk('recurring red reopens same tasks (no new)', st.tasks.length === 6 && evo2.length === 5 && sync3.includes('重开 4') && sync3.includes('新增任务 0'), sync3)
chk('reopened tasks are open+red', evo2.filter(t => t.evoKey !== pausedKey).every(t => t.status === 'open' && t.red === true))

// green again + recheck closes all open evo tasks (paused left)
writeFixtures(false)
const recheck2 = await run('evo_recheck')
st = readTaskbar(taskbarDir)
chk('recheck closes reopened tasks', recheck2.includes('自动销项 4') && st.tasks.filter(t => t.evoKey && t.status === 'done').length === 4)

// pending open tasks absent; scan zero; status
const scan0 = await run('evo_scan')
chk('scan reports zero red when all green', scan0.includes('红项 0 项') && scan0.includes('当前无红项'))

// config auto-created with empty sources on fresh dir
const tmp2 = mkdtempSync(join(WS, '_tmp_evo_cfg_'))
const lc = loadConfig(tmp2)
chk('fresh config auto-created with empty sources', existsSync(lc.cfgPath) && Array.isArray(lc.cfg.sources) && lc.cfg.sources.length === 0 && lc.cfg.intervalMin === 0)

console.log(`\nSMOKE RESULT: ${pass} PASS / ${fail} FAIL`)
for (const d of [tmp, tmp2]) { try { rmSync(d, { recursive: true, force: true }) } catch {} }
process.exit(fail === 0 ? 0 : 9)

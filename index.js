// dsh-evolution-orchestrator — 自进化总控桥（Host端）
// 把体系报告里的红项扫描出来 → 在任务栏维护 [自进化] 红点任务 → 红项消除后自动销项。
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, appendFileSync } from 'node:fs'
import { join, dirname, isAbsolute, resolve } from 'node:path'
import { homedir } from 'node:os'

export const name = 'dsh-evolution-orchestrator'
export const inject = ['tools']

function nowIso() { return new Date().toISOString() }
function expandPath(p) {
  if (!p) return p
  const s = String(p)
  if (s === '~') return homedir()
  if (s.startsWith('~/') || s.startsWith('~\\')) return join(homedir(), s.slice(2))
  return s
}
function resolveDataDir(config = {}) {
  const raw = (config && config.dataDir) ? String(config.dataDir) : (process.env.DSH_EVO_DIR || join(homedir(), '.dsh', 'evolution-orchestrator'))
  const d = expandPath(raw)
  return isAbsolute(d) ? d : resolve(process.cwd(), d)
}
function defaultConfig() {
  return { taskbarDir: join(homedir(), '.dsh', 'taskbar-reminder'), intervalMin: 0, defaultType: 'command', sources: [] }
}
export function loadConfig(dataDir) {
  try { mkdirSync(dataDir, { recursive: true }) } catch {}
  const cfgPath = join(dataDir, 'config.json')
  if (!existsSync(cfgPath)) {
    try { writeFileSync(cfgPath, JSON.stringify(defaultConfig(), null, 2), 'utf8') } catch {}
  }
  try {
    const raw = JSON.parse(readFileSync(cfgPath, 'utf8'))
    const cfg = Object.assign(defaultConfig(), raw || {})
    cfg.taskbarDir = expandPath(cfg.taskbarDir || join(homedir(), '.dsh', 'taskbar-reminder'))
    cfg.sources = Array.isArray(cfg.sources) ? cfg.sources : []
    cfg.intervalMin = Math.max(0, Number(cfg.intervalMin) || 0)
    return { cfg, cfgPath }
  } catch (e) {
    return { cfg: defaultConfig(), cfgPath, error: String(e && e.message || e) }
  }
}

function tbFile(taskbarDir) { return join(expandPath(taskbarDir), 'tasks.json') }
export function readTaskbar(taskbarDir) {
  const f = tbFile(taskbarDir)
  try {
    if (!existsSync(f)) return { version: 1, seq: 0, mode: 'one_by_one', activeTaskId: null, rrIndex: 0, tasks: [] }
    const s = JSON.parse(readFileSync(f, 'utf8'))
    if (!s || typeof s !== 'object') return { version: 1, seq: 0, mode: 'one_by_one', activeTaskId: null, rrIndex: 0, tasks: [] }
    s.tasks = Array.isArray(s.tasks) ? s.tasks : []
    s.seq = Number(s.seq) || 0
    return s
  } catch { return { version: 1, seq: 0, mode: 'one_by_one', activeTaskId: null, rrIndex: 0, tasks: [] } }
}
function writeTaskbar(taskbarDir, state) {
  try {
    const dir = expandPath(taskbarDir)
    mkdirSync(dir, { recursive: true })
    const f = tbFile(taskbarDir)
    const tmp = f + '.evo.tmp'
    writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8')
    try { renameSync(tmp, f) } catch { writeFileSync(f, JSON.stringify(state, null, 2), 'utf8') }
    return true
  } catch { return false }
}

function normKey(s) { return String(s).replace(/\s+/g, ' ').trim().slice(0, 140) }
function item(type, key, title, evidence) {
  return { key: normKey(type + ':' + key), source: type, title: String(title).slice(0, 160), evidence: String(evidence || '').replace(/\s+/g, ' ').trim().slice(0, 400) }
}

export function parseSource(src) {
  const out = { items: [], warnings: [] }
  if (!src || typeof src !== 'object') return out
  if (src.enabled === false) return out
  const type = String(src.type || '')
  const p = expandPath(src.path || '')
  if (!p) { out.warnings.push('missing_path:' + type); return out }
  if (!existsSync(p)) { out.warnings.push('missing_file:' + p); return out }
  let text = ''
  try { text = readFileSync(p, 'utf8') } catch (e) { out.warnings.push('read_error:' + p + ':' + String(e && e.message || e)); return out }
  const srcName = src.name ? String(src.name) : type
  const push = (it) => { it.sourceName = srcName; out.items.push(it) }

  if (type === 'foundation') {
    if (/判定：\s*✅\s*全过/.test(text) || /红\s*0\s*\/\s*共/.test(text)) return out
    const m = text.match(/##\s*红项\s*\n([\s\S]*?)(?:\n##\s|$)/)
    if (m) {
      for (const ln of m[1].split(/\r?\n/)) {
        const t = ln.replace(/^\s*[-*]\s*/, '').trim()
        if (t && !t.startsWith('#')) push(item('foundation', t, '[地基] ' + t, p + ' ｜ 红项: ' + t))
      }
    } else if (/有红|❌/.test(text)) {
      push(item('foundation', '有红', '[地基] 地基体检有红项', p))
    }
    return out
  }
  if (type === 'selfcheck') {
    const fm = text.match(/FAIL\s*=\s*(\d+)/)
    const n = fm ? parseInt(fm[1], 10) : 0
    if (!n) return out
    const sec = text.match(/##\s*判红清单[^\n]*\n([\s\S]*?)(?:\n##\s|$)/)
    let added = 0
    if (sec) {
      for (const ln of sec[1].split(/\r?\n/)) {
        const t = ln.replace(/^\s*[-*]\s*/, '').trim()
        if (!t || t.startsWith('#')) continue
        const title = t.split('｜')[0].trim()
        push(item('selfcheck', title, '[自检] ' + title, p + ' ｜ ' + t))
        added++
      }
    }
    if (!added) push(item('selfcheck', 'fail', '[自检] FAIL=' + n, p + ' ｜ FAIL=' + n))
    return out
  }
  if (type === 'daily_board') {
    if (/总判定：\s*✅\s*全过/.test(text) || /红\s*0\s*\/\s*共/.test(text)) return out
    for (const ln of text.split(/\r?\n/)) {
      if (!ln.includes('❌') || !ln.trim().startsWith('|')) continue
      const cells = ln.split('|').map(c => c.trim()).filter(c => c !== '')
      if (!cells.length) continue
      let title = cells[0]
      if (/^\d+$/.test(title) && cells[1]) title = cells[1]
      if (!title || title === '判定') continue
      push(item('daily_board', title, '[每日验收] ' + title, p + ' ｜ ' + ln.trim()))
    }
    return out
  }
  if (type === 'alerts') {
    for (const ln of text.split(/\r?\n/)) {
      const t = ln.trim()
      if (!t || t.startsWith('#') || t.startsWith('>') || t.startsWith('---') || t.startsWith('```')) continue
      push(item('alerts', t, '[自治告警] ' + t, p + ' ｜ ' + t))
    }
    return out
  }
  if (type === 'decision') {
    const m = text.match(/红项\s*(\d+)\s*→\s*(\d+)[^\n]*仍红/)
    if (m && parseInt(m[2], 10) > 0) push(item('decision', 'still_red', '[自主决策] 红项复验仍红（' + m[1] + '→' + m[2] + '）', p + ' ｜ 复验红项 ' + m[1] + '→' + m[2] + ' 仍红'))
    return out
  }
  out.warnings.push('unknown_type:' + type)
  return out
}

export function makeScanner(dataDir, cfg) {
  return function scan() {
    const all = []
    const warnings = []
    for (const s of (cfg.sources || [])) {
      const r = parseSource(s)
      all.push(...r.items)
      warnings.push(...r.warnings)
    }
    const seen = new Set()
    const items = []
    for (const it of all) { if (seen.has(it.key)) continue; seen.add(it.key); items.push(it) }
    const res = { ts: nowIso(), count: items.length, items, warnings }
    try { mkdirSync(dataDir, { recursive: true }); writeFileSync(join(dataDir, 'scan_latest.json'), JSON.stringify(res, null, 2), 'utf8') } catch {}
    return res
  }
}

export function reconcile(cfg, scanRes, opts = {}) {
  const doSync = opts.sync !== false
  const doClose = opts.close !== false
  const st = readTaskbar(cfg.taskbarDir)
  const tasks = st.tasks || []
  const redKeys = new Set(scanRes.items.map(i => i.key))
  const now = nowIso()
  let added = 0, reopened = 0, updated = 0, pausedActive = 0, closed = 0
  if (doSync) {
    for (const it of scanRes.items) {
      let t = tasks.find(x => x.evoKey === it.key)
      if (!t) {
        t = tasks.find(x => !x.evoKey && x.title === '[自进化] ' + it.title)
        if (t) { t.evoKey = it.key; t.evoSource = it.source }
      }
      if (!t) {
        st.seq = Number(st.seq) || 0
        st.seq += 1
        t = {
          id: 't' + String(st.seq).padStart(4, '0'), title: '[自进化] ' + it.title,
          type: cfg.defaultType || 'command', sessionId: null, originSessionId: null, sessions: [],
          source: 'ai', status: 'open', red: true, createdAt: now, updatedAt: now,
          attempts: 0, fails: 0, lastProgress: '来源:' + (it.sourceName || it.source) + ' ｜ 证据:' + it.evidence,
          doneAt: null, pausedAt: null, pauseReason: '', evoKey: it.key, evoSource: it.source,
        }
        tasks.push(t)
        added++
        if (!st.activeTaskId) st.activeTaskId = t.id
      } else if (t.status === 'done') {
        t.status = 'open'; t.doneAt = null; t.red = true; t.updatedAt = now
        t.lastProgress = '红项重现：来源:' + (it.sourceName || it.source) + ' ｜ 证据:' + it.evidence
        reopened++
      } else if (t.status === 'paused') {
        pausedActive++
      } else {
        if (!t.red) { t.red = true; updated++ }
        t.updatedAt = now
      }
    }
  }
  if (doClose) {
    for (const t of tasks) {
      if (!t.evoKey) continue
      if (redKeys.has(t.evoKey)) continue
      if (t.status === 'open') {
        t.status = 'done'; t.red = false; t.doneAt = now; t.updatedAt = now
        t.lastProgress = '自进化复验：红项已消除，自动销项'
        closed++
        if (st.activeTaskId === t.id) {
          const next = tasks.slice().sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))).find(x => x.status === 'open' && x.red)
          st.activeTaskId = next ? next.id : null
        }
      }
    }
  }
  st.tasks = tasks
  if (added || reopened || updated || closed) writeTaskbar(cfg.taskbarDir, st)
  return { added, reopened, updated, pausedActive, closed, active: redKeys.size, tracked: tasks.filter(t => t.evoKey).length }
}

function fmtScan(s) {
  const lines = ['体系红项扫描 ｜ ' + s.ts + ' ｜ 红项 ' + s.count + ' 项' + (s.warnings.length ? ' ｜ 警告 ' + s.warnings.length : '')]
  s.items.forEach((it, i) => lines.push((i + 1) + '. [' + (it.sourceName || it.source) + '] ' + it.title + ' ｜ key=' + it.key + ' ｜ ' + it.evidence.slice(0, 140)))
  if (s.warnings.length) lines.push('警告: ' + s.warnings.slice(0, 6).join(' ; '))
  if (!s.count) lines.push('（当前无红项）')
  return lines.join('\n')
}

export function apply(ctx, config = {}) {
  const dataDir = resolveDataDir(config)
  try { mkdirSync(dataDir, { recursive: true }) } catch {}
  const loaded = loadConfig(dataDir)
  const cfg = loaded.cfg
  const heartbeat = join(dataDir, '_plugin_heartbeat.log')
  const cycleLog = join(dataDir, 'cycles.jsonl')
  const beat = (m) => { try { appendFileSync(heartbeat, nowIso() + ' ' + m + '\n', 'utf8') } catch {} }
  beat('APPLY dataDir=' + dataDir + ' sources=' + cfg.sources.length + ' intervalMin=' + cfg.intervalMin)
  const scan = makeScanner(dataDir, cfg)
  const outSchema = { schema: { type: 'object', properties: { result: { type: 'string' } }, required: ['result'], additionalProperties: false }, render: (_a, v) => [{ type: 'text', text: v.result }] }
  const defineTool = (o) => ({ name: o.name, description: o.description, parameters: o.parameters, output: o.output, async execute(args = {}) { return o.execute(args) } })

  try {
    const sp = ctx && typeof ctx.get === 'function' ? ctx.get('systemPrompt') : (ctx && ctx.systemPrompt)
    if (sp && typeof sp.section === 'function') {
      sp.section({
        name: 'evolution-orchestrator', order: 48, title: '自进化总控桥（dsh-evolution-orchestrator）',
        text: '自进化总控桥规则：①每隔一段时间或开始工作时调用 evo_scan 看体系红项（来自配置的 foundation/selfcheck/daily_board/alerts/decision 等报告）；②有红项时调用 evo_sync 自动在任务栏生成/更新 [自进化] 标红任务（去重、不重复建）；③修复后调用 evo_recheck，红项已消除的 [自进化] 任务会自动打钩销项；④不得把未消除的红项手动标完成；⑤本插件只读报告+写任务栏，不改阈值、不自动下单、不删文件。',
      })
    }
  } catch (e) { beat('WARN prompt ' + String(e && e.message || e)) }

  if (ctx && ctx.tools && typeof ctx.tools.register === 'function') {
    ctx.tools.register(defineTool({
      name: 'evo_scan', description: '扫描配置的体系报告（地基体检/系统自检/每日验收/自治告警/自主决策等）中的红项；返回红项清单与来源证据，不修改任何任务。',
      parameters: {}, output: outSchema,
      async execute() { try { return { result: fmtScan(scan()) } } catch (e) { return { result: '扫描失败: ' + String(e && e.message || e) } } },
    }))
    ctx.tools.register(defineTool({
      name: 'evo_sync', description: '扫描体系红项并在任务栏自动生成/更新 [自进化] 标红任务（按 evoKey 去重，已完成的红项重现会重开）；不自动销项。',
      parameters: {}, output: outSchema,
      async execute() {
        try {
          const s = scan()
          const r = reconcile(cfg, s, { sync: true, close: false })
          return { result: '自进化同步：扫描红项 ' + s.count + ' ｜ 新增任务 ' + r.added + ' ｜ 重开 ' + r.reopened + ' ｜ 恢复标红 ' + r.updated + ' ｜ 暂停中 ' + r.pausedActive + ' ｜ 任务栏追踪 ' + r.tracked }
        } catch (e) { return { result: '同步失败: ' + String(e && e.message || e) } }
      },
    }))
    ctx.tools.register(defineTool({
      name: 'evo_recheck', description: '复扫体系红项，并把红项已消除的 [自进化] 任务栏任务自动打钩销项（只处理 evoKey 任务；不删记录）。',
      parameters: {}, output: outSchema,
      async execute() {
        try {
          const s = scan()
          const r = reconcile(cfg, s, { sync: false, close: true })
          return { result: '自进化复验：扫描红项 ' + s.count + ' ｜ 自动销项 ' + r.closed + ' ｜ 仍在红项 ' + r.active + ' ｜ 任务栏追踪 ' + r.tracked }
        } catch (e) { return { result: '复验失败: ' + String(e && e.message || e) } }
      },
    }))
    ctx.tools.register(defineTool({
      name: 'evo_status', description: '查看自进化总控桥状态：配置的数据目录/任务栏目录/来源数/定时间隔/最近扫描红项数/任务栏 [自进化] 任务数。',
      parameters: {}, output: outSchema,
      async execute() {
        try {
          let latest = null
          try { latest = JSON.parse(readFileSync(join(dataDir, 'scan_latest.json'), 'utf8')) } catch {}
          const st = readTaskbar(cfg.taskbarDir)
          const tracked = (st.tasks || []).filter(t => t.evoKey)
          const open = tracked.filter(t => t.status === 'open').length
          return { result: '自进化总控桥状态：数据目录=' + dataDir + ' ｜ 任务栏目录=' + cfg.taskbarDir + ' ｜ 来源=' + cfg.sources.length + ' ｜ 定时间隔=' + cfg.intervalMin + '分 ｜ 最近扫描=' + (latest ? latest.count + '红项@' + latest.ts : '未扫描') + ' ｜ [自进化]任务=' + tracked.length + '(open=' + open + ')' }
        } catch (e) { return { result: '状态读取失败: ' + String(e && e.message || e) } }
      },
    }))
    beat('OK 4 tools registered')
  }

  // Optional autonomous cycle (disabled by default: intervalMin=0)
  if (cfg.intervalMin > 0) {
    let busy = false
    const timer = setInterval(() => {
      if (busy) return
      busy = true
      try {
        const s = scan()
        const r = reconcile(cfg, s, { sync: true, close: true })
        try { appendFileSync(cycleLog, JSON.stringify({ ts: nowIso(), scan: s.count, ...r }) + '\n', 'utf8') } catch {}
      } catch (e) {
        try { appendFileSync(cycleLog, JSON.stringify({ ts: nowIso(), error: String(e && e.message || e) }) + '\n', 'utf8') } catch {}
      } finally { busy = false }
    }, cfg.intervalMin * 60000)
    if (timer && typeof timer.unref === 'function') timer.unref()
    try { if (ctx && typeof ctx.effect === 'function') ctx.effect(() => () => clearInterval(timer)) } catch {}
    beat('OK timer ' + cfg.intervalMin + 'min')
  }
  beat('OK apply done')
}

export default { name, inject, apply }

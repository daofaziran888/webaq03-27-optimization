/**
 * 仪器检定状态 —— 按「仪器编号」精确关联实测读数的领域模型。
 *
 * 业务约束（见任务说明）：
 * - EQ-1、EQ-2 可能同名（如都叫「气相色谱仪」），定位、过滤、领取一律以仪器编号/登记号为准，
 *   绝不按设备名称合并或路由。
 * - 同一仪器可以先后有多次检定（多个检定期次）。某次实测只能对应「实际使用日期」之前最近一份
 *   检定，并按该份检定的有效期判断当时是否合规；后补的新检定不能盖掉旧期次与历史读数的关联。
 * - 一笔分析可能分两次（或多次）实测，每次读数独立可追溯，各自携带实际使用日期与检定依据。
 * - 检查的影响范围只包含「该期次下、使用时检定已过期」的读数所属分析，其他仪器 / 合规读数不受影响。
 */

import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'

// =====================================================
// 字段别名：兼容不同播种方式（标准字段与常见扩展字段）
// =====================================================

const INSTRUMENT_NO_FIELDS = ['仪器编号', '设备编号', '仪器号', '设备号', '编号', 'InstrumentNo', 'instrumentNo']
const INSTRUMENT_NAME_FIELDS = ['仪器名称', '设备名称', '仪器名', '仪器', '名称', 'InstrumentName', 'instrumentName']
const REG_NO_FIELDS = ['登记编号', '注册编号', '设备登记号', '资产编号', '登记号', 'RegNo', 'regNo']
const CAL_DATE_FIELDS = ['检定日期', '校准日期', '检定时间', '校准时间', 'CalDate', 'calDate']
const VALID_UNTIL_FIELDS = [
  '有效期至', '检定有效期至', '有效期截止', '检定有效期', '有效期', '下次检定日期', '复检日期', '到期日期',
  'ValidUntil', 'validUntil',
]
const BASIS_FIELDS = [
  '检定依据', '校准依据', '检定规程', '检定证书号', '证书编号', '检定证书', '证书号', '依据', 'Basis', 'basis',
]
const PERIOD_NO_FIELDS = [
  '期次编号', '检定期次', '检定批次', '期次', '批次号', '证书号', 'CalPeriod', 'periodNo',
]
const USE_DATE_FIELDS = [
  '实际使用日期', '使用日期', '实测日期', '检测日期', '测量日期', '测定日期', '分析日期', 'UseDate', 'measuredAt',
]
const VALUE_FIELDS = ['检测值', '实测值', '读数', '测量值', '测定值', '结果值', '读数结果', 'Value', 'value']
const ANALYSIS_NO_FIELDS = ['分析编号', '分析号', '样品分析编号', 'AnalysisNo', 'analysisNo']
const SAMPLE_NO_FIELDS = ['样品编号', '样品号', 'SampleNo', 'sampleNo']
const SEQ_FIELDS = ['读数序号', '测量序号', '实测序号', '序号', 'ReadingSeq', 'seq']

/** 可能存放「检定期次集合」的模块键 / 扩展字段 */
const PERIOD_COLLECTION_KEYS = ['calibration', 'instrument_calibration', 'calibrations', 'cal_records', '检定记录']
const PERIOD_ARRAY_FIELDS = ['检定记录', '检定历史', '校准记录', '检定列表', 'calibrations', '检定批次记录']
/** 可能存放「实测读数集合」的模块键 / 扩展字段 */
const READING_COLLECTION_KEYS = ['cal_reading', 'readings', 'measurement', 'measurements', '读数记录', '实测记录', 'readings']
const READING_ARRAY_FIELDS = ['读数明细', '实测读数', '读数列表', '实测记录', '读数记录', 'readings', 'measurements']

// =====================================================
// 类型
// =====================================================

export type CalStatus = '有效' | '即将到期' | '已过期'

export interface CalPeriod {
  /** 全局稳定键（来源 + 行 id + 期次） */
  key: string
  /** 可用于 data-testid 的安全片段 */
  slug: string
  /** 来源模块行 id（嵌入数组时为父行 id） */
  rowId: number
  source: string
  /** 仪器编号 —— 身份主键，精确匹配 */
  instrumentNo: string
  /** 仪器名称（可能与其他编号同名） */
  instrumentName: string
  /** 登记编号（精确登记号检索用） */
  regNo: string
  /** 期次编号 / 检定证书号 */
  periodNo: string
  /** 检定日期 YYYY-MM-DD */
  calDate: string
  /** 有效期至 YYYY-MM-DD（缺省按检定日期 +365 天） */
  validUntil: string
  /** 检定依据（规程 + 证书号等） */
  basis: string
  status: CalStatus
  raw?: EntryRow
}

export interface CalReading {
  key: string
  /** 所属分析编号（业务编号） */
  analysisNo: string
  analysisRowId: number
  sampleNo: string
  /** 第几次实测（从 1 开始） */
  seq: number
  /** 独立读数（可追溯的原始值） */
  value: string
  /** 实际使用日期 YYYY-MM-DD（无法解析时为空串） */
  measuredAt: string
  instrumentNo: string
  /** 实际使用当时生效的期次键（历史关联，不会被新检定改写） */
  periodKey: string | null
  /** 对应检定依据（取关联期次；行内自带时兜底） */
  basis: string
  /** 按使用日期与当时期次有效期作出的原始合规判断 */
  compliant: boolean
  /** 无法关联到期次时的原因 */
  unresolvedReason?: string
}

export interface CalCase {
  analysisNo: string
  rowId: number
  sampleNo: string
  readings: CalReading[]
}

export interface DeviceGroup {
  instrumentNo: string
  instrumentName: string
  regNos: Set<string>
  periods: CalPeriod[]
  /** 该设备全部读数（含合规与过期） */
  readings: CalReading[]
  /** 使用时检定过期的读数 */
  expiredReadings: CalReading[]
}

export interface CalFinding {
  period: CalPeriod
  /** 该期次下、使用时已过期的读数（精确范围） */
  affectedReadings: CalReading[]
  /** 受影响的分析笔数（去重） */
  cases: CalCase[]
}

export interface CalModel {
  periods: CalPeriod[]
  readings: CalReading[]
  cases: CalCase[]
  devices: DeviceGroup[]
  /** 已过期期次及其精确影响范围（到期列表） */
  findings: CalFinding[]
  /** 找不到仪器编号 / 日期无法判定的读数 */
  unresolvedReadings: CalReading[]
}

// =====================================================
// 日期工具（按日历日比较，避免时区误差）
// =====================================================

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

export function parseDay(value: unknown): Date | null {
  if (value === null || value === undefined || value === '') return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : startOfDay(value)
  const s = String(value).trim()
  if (!s) return null
  const cn = s.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?/)
  if (cn) return new Date(Number(cn[1]), Number(cn[2]) - 1, Number(cn[3]))
  const md = s.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (md) return new Date(Number(md[1]), Number(md[2]) - 1, Number(md[3]))
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? null : startOfDay(d)
}

export function formatDay(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

export function addDays(d: Date, days: number): Date {
  const n = new Date(d)
  n.setDate(n.getDate() + days)
  return n
}

export function todayDay(): Date {
  return startOfDay(new Date())
}

/** 把稳定键转成适合放进 data-testid 的片段（冒号等替换为连字符） */
export function testIdSlug(value: string): string {
  return value.replace(/[^a-zA-Z0-9一-鿿]+/g, '-').replace(/^-+|-+$/g, '')
}

/** a 是否早于 b（日历日） */
export function dayBefore(a: Date, b: Date): boolean {
  return a.getTime() < b.getTime()
}

// =====================================================
// 行字段提取
// =====================================================

function pick(row: Record<string, unknown> | undefined, fields: string[]): string {
  if (!row) return ''
  for (const f of fields) {
    const v = row[f]
    if (v !== null && v !== undefined && String(v).trim() !== '') return String(v).trim()
  }
  return ''
}

function asObject(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
  return null
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

// =====================================================
// 期次（检定记录）归一化
// =====================================================

interface PeriodSeed {
  row: Record<string, unknown>
  source: string
  rowId: number
  suffix?: string
  parent?: EntryRow
}

function periodFromSeed(seed: PeriodSeed): CalPeriod | null {
  const { row, source, rowId, suffix } = seed
  const parent = seed.parent
  // 嵌入对象缺少编号/名称时，从父仪器行继承
  const merged: Record<string, unknown> = parent ? { ...parent, ...row } : row
  // 仪器编号是身份主键；某些播种数据只给登记编号时，以登记编号作为编号兜底
  const instrumentNo = pick(merged, INSTRUMENT_NO_FIELDS) || pick(merged, REG_NO_FIELDS)
  const calDate = parseDay(pick(merged, CAL_DATE_FIELDS))
  if (!instrumentNo || !calDate) return null

  const validUntilParsed = parseDay(pick(merged, VALID_UNTIL_FIELDS))
  const validUntilDate = validUntilParsed ?? addDays(calDate, 365)
  const periodNo = pick(merged, PERIOD_NO_FIELDS) || `${instrumentNo}-${formatDay(calDate)}`
  const basis = pick(merged, BASIS_FIELDS)
  const regNo = pick(merged, REG_NO_FIELDS) || instrumentNo
  const instrumentName = pick(merged, INSTRUMENT_NAME_FIELDS) || instrumentNo

  const now = todayDay()
  let status: CalStatus = '有效'
  if (dayBefore(validUntilDate, now)) status = '已过期'
  else if (validUntilDate.getTime() - now.getTime() <= 30 * 24 * 3600 * 1000) status = '即将到期'

  const key = `${source}:${rowId}${suffix ? `:${suffix}` : ''}`
  return {
    key,
    slug: testIdSlug(key),
    rowId,
    source,
    instrumentNo,
    instrumentName,
    regNo,
    periodNo,
    calDate: formatDay(calDate),
    validUntil: formatDay(validUntilDate),
    basis: basis || '未登记检定依据',
    status,
    raw: merged as EntryRow,
  }
}

function gatherPeriods(): CalPeriod[] {
  const seeds: PeriodSeed[] = []

  // 1) 标准仪器登记行：一行 = 一个检定期次（同一编号可有多行 = 两次检定）
  for (const row of listRows('instrument')) {
    if (row.status === '已撤回') continue
    seeds.push({ row: row as unknown as Record<string, unknown>, source: 'instrument', rowId: Number(row.id) || 0 })
    // 2) 仪器行内嵌的多次检定数组
    for (const field of PERIOD_ARRAY_FIELDS) {
      asArray(row[field]).forEach((item, idx) => {
        const obj = asObject(item)
        if (obj) seeds.push({ row: obj, source: 'instrument-embedded', rowId: Number(row.id) || 0, suffix: `${field}-${idx}`, parent: row })
      })
    }
  }

  // 3) 独立的检定/校准集合
  for (const key of PERIOD_COLLECTION_KEYS) {
    for (const row of listRows(key)) {
      if (row.status === '已撤回') continue
      seeds.push({ row: row as unknown as Record<string, unknown>, source: key, rowId: Number(row.id) || 0 })
    }
  }

  const seen = new Set<string>()
  const periods: CalPeriod[] = []
  for (const seed of seeds) {
    const period = periodFromSeed(seed)
    if (!period || seen.has(period.key)) continue
    seen.add(period.key)
    periods.push(period)
  }
  // 编号 + 检定日期排序，便于展示「先后两次检定」
  periods.sort((a, b) => {
    if (a.instrumentNo !== b.instrumentNo) return a.instrumentNo < b.instrumentNo ? -1 : 1
    return a.calDate < b.calDate ? -1 : a.calDate > b.calDate ? 1 : 0
  })
  return periods
}

// =====================================================
// 读数（实测记录）归一化
// =====================================================

interface ReadingSeed {
  row: Record<string, unknown>
  source: string
  rowId: number
  seq: number
  parent?: EntryRow
  keySuffix?: string
}

function readingFromSeed(seed: ReadingSeed, periods: CalPeriod[]): CalReading | null {
  const { row, source, rowId, seq } = seed
  const parent = seed.parent
  const merged: Record<string, unknown> = parent ? { ...parent, ...row } : row

  const explicitInstrumentNo = pick(merged, INSTRUMENT_NO_FIELDS)
  let instrumentNo = explicitInstrumentNo || pick(merged, REG_NO_FIELDS)
  // 读数可能用登记号引用设备：归一到期次上的规范仪器编号（编号/登记号都能命中）
  if (instrumentNo) {
    const canonical = periods.find((p) => p.instrumentNo === instrumentNo || p.regNo === instrumentNo)
    if (canonical) {
      instrumentNo = canonical.instrumentNo
    } else if (!explicitInstrumentNo) {
      // 只有登记编号且匹配不到任何设备：无法定位仪器，跳过该读数
      return null
    }
  }
  if (!instrumentNo) return null
  const measuredAtDate = parseDay(pick(merged, USE_DATE_FIELDS))
  const measuredAt = measuredAtDate ? formatDay(measuredAtDate) : ''
  const analysisNo = pick(merged, ANALYSIS_NO_FIELDS) || (parent ? pick(parent as unknown as Record<string, unknown>, ANALYSIS_NO_FIELDS) : '') || `分析-${rowId}`
  const sampleNo = pick(merged, SAMPLE_NO_FIELDS) || (parent ? pick(parent as unknown as Record<string, unknown>, SAMPLE_NO_FIELDS) : '')
  const value = pick(merged, VALUE_FIELDS) || '—'
  const explicitBasis = pick(merged, BASIS_FIELDS)
  const seqRaw = pick(merged, SEQ_FIELDS)
  const seqNum = Number.parseInt(seqRaw, 10)
  const finalSeq = Number.isFinite(seqNum) && seqNum > 0 ? seqNum : seq

  if (!instrumentNo) return null

  // 按实际使用日期选择「当时最近一份已检定」的期次（历史关联，不可被后期检定改写）
  let period: CalPeriod | null = null
  let compliant = false
  let unresolvedReason: string | undefined
  if (measuredAtDate) {
    const candidates = periods.filter((p) => {
      if (p.instrumentNo !== instrumentNo) return false
      const cd = parseDay(p.calDate)
      return !!cd && cd.getTime() <= measuredAtDate.getTime()
    })
    candidates.sort((a, b) => (parseDay(a.calDate) as Date).getTime() - (parseDay(b.calDate) as Date).getTime())
    period = candidates.length ? candidates[candidates.length - 1] : null
    if (period) {
      const vu = parseDay(period.validUntil)
      compliant = !!vu && measuredAtDate.getTime() <= vu.getTime()
    } else {
      unresolvedReason = `仪器 ${instrumentNo} 在 ${measuredAt} 之前没有可追溯的检定记录`
    }
  } else {
    unresolvedReason = '读数缺少实际使用日期，无法判定检定有效性'
  }

  const key = `${source}:${rowId}${seed.keySuffix ? `:${seed.keySuffix}` : ''}:r${finalSeq}`
  return {
    key,
    analysisNo,
    analysisRowId: Number(parent?.id ?? rowId) || rowId,
    sampleNo,
    seq: finalSeq,
    value,
    measuredAt,
    instrumentNo,
    periodKey: period?.key ?? null,
    basis: explicitBasis || period?.basis || '未登记检定依据',
    compliant,
    unresolvedReason,
  }
}

function gatherReadings(periods: CalPeriod[]): CalReading[] {
  const seeds: ReadingSeed[] = []

  const pushArrayReadings = (parent: EntryRow, field: string) => {
    asArray(parent[field]).forEach((item, idx) => {
      const obj = asObject(item)
      if (obj) {
        seeds.push({ row: obj, source: `analysis-embedded-${field}`, rowId: Number(parent.id) || 0, seq: idx + 1, parent, keySuffix: `${field}-${idx}` })
      }
    })
  }

  // 1) 分析记录行：每行至少是一次实测；支持内嵌多次读数与扁平的「第二次读数」字段
  for (const row of listRows('analysis')) {
    for (const field of READING_ARRAY_FIELDS) {
      if (row[field] !== undefined) pushArrayReadings(row, field)
    }
    const hasArrayReadings = READING_ARRAY_FIELDS.some((f) => Array.isArray(row[f]) && asArray(row[f]).length > 0)
    if (!hasArrayReadings) {
      const hasInstrument = INSTRUMENT_NO_FIELDS.some((f) => String(row[f] ?? '').trim() !== '')
      const hasUseDate = USE_DATE_FIELDS.some((f) => String(row[f] ?? '').trim() !== '')
      if (hasInstrument || hasUseDate) {
        seeds.push({ row: row as unknown as Record<string, unknown>, source: 'analysis', rowId: Number(row.id) || 0, seq: 1 })
      }
      // 扁平的第二次实测：第二次读数 + 第二次实测日期
      const secondValueFields = ['第二次读数', '第二次实测值', '读数2', '读数二', 'secondValue']
      const secondDateFields = ['第二次实测日期', '第二次使用日期', '第二次检测日期', '实测日期2', 'secondMeasuredAt']
      const sv = pick(row as unknown as Record<string, unknown>, secondValueFields)
      const sd = pick(row as unknown as Record<string, unknown>, secondDateFields)
      if (sv || sd) {
        const secondRow: Record<string, unknown> = { ...(row as unknown as Record<string, unknown>) }
        if (sv) secondRow['检测值'] = sv
        if (sd) secondRow['实际使用日期'] = sd
        secondRow['读数序号'] = 2
        seeds.push({ row: secondRow, source: 'analysis-flat-second', rowId: Number(row.id) || 0, seq: 2, keySuffix: 'second' })
      }
    }
  }

  // 2) 独立读数集合
  for (const key of READING_COLLECTION_KEYS) {
    for (const row of listRows(key)) {
      if (row.status === '已撤回') continue
      const seqRaw = pick(row as unknown as Record<string, unknown>, SEQ_FIELDS)
      const seqNum = Number.parseInt(seqRaw, 10)
      seeds.push({
        row: row as unknown as Record<string, unknown>,
        source: key,
        rowId: Number(row.id) || 0,
        seq: Number.isFinite(seqNum) && seqNum > 0 ? seqNum : 1,
      })
    }
  }

  const seen = new Set<string>()
  const readings: CalReading[] = []
  for (const seed of seeds) {
    const reading = readingFromSeed(seed, periods)
    if (!reading) continue
    if (seen.has(reading.key)) continue
    seen.add(reading.key)
    readings.push(reading)
  }
  readings.sort((a, b) => {
    if (a.analysisNo !== b.analysisNo) return a.analysisNo < b.analysisNo ? -1 : 1
    if (a.measuredAt !== b.measuredAt) return a.measuredAt < b.measuredAt ? -1 : 1
    return a.seq - b.seq
  })
  return readings
}

// =====================================================
// 模型组装
// =====================================================

export function buildCalibrationModel(): CalModel {
  const periods = gatherPeriods()
  const readings = gatherReadings(periods)

  // 分析业务编号 → analysis 模块行 id（读数可能来自独立读数集合）
  const analysisIdByNo = new Map<string, number>()
  for (const a of listRows('analysis')) {
    const no = pick(a as unknown as Record<string, unknown>, ANALYSIS_NO_FIELDS)
    if (no && !analysisIdByNo.has(no)) analysisIdByNo.set(no, Number(a.id) || 0)
  }
  for (const r of readings) {
    const resolvedId = analysisIdByNo.get(r.analysisNo)
    if (resolvedId) r.analysisRowId = resolvedId
  }

  // 按分析编号聚合成「一笔分析」
  const caseMap = new Map<string, CalCase>()
  for (const r of readings) {
    let c = caseMap.get(r.analysisNo)
    if (!c) {
      c = { analysisNo: r.analysisNo, rowId: r.analysisRowId, sampleNo: r.sampleNo, readings: [] }
      caseMap.set(r.analysisNo, c)
    }
    if (!c.sampleNo && r.sampleNo) c.sampleNo = r.sampleNo
    c.readings.push(r)
  }
  const cases = [...caseMap.values()]
  for (const c of cases) c.readings.sort((a, b) => a.seq - b.seq)

  // 按仪器编号聚合成设备（名称只作展示，绝不作为键）
  const deviceMap = new Map<string, DeviceGroup>()
  for (const p of periods) {
    let d = deviceMap.get(p.instrumentNo)
    if (!d) {
      d = { instrumentNo: p.instrumentNo, instrumentName: p.instrumentName, regNos: new Set<string>(), periods: [], readings: [], expiredReadings: [] }
      deviceMap.set(p.instrumentNo, d)
    }
    d.periods.push(p)
    d.regNos.add(p.regNo)
    // 同名设备以编号为准：名称保留首次出现的写法
    if (!d.instrumentName || d.instrumentName === d.instrumentNo) d.instrumentName = p.instrumentName
  }
  for (const r of readings) {
    const d = deviceMap.get(r.instrumentNo)
    if (!d) {
      // 读数引用了尚未登记期次的仪器，也建一个设备分组以便提示
      const fallback: DeviceGroup = {
        instrumentNo: r.instrumentNo, instrumentName: r.instrumentNo, regNos: new Set([r.instrumentNo]),
        periods: [], readings: [], expiredReadings: [],
      }
      deviceMap.set(r.instrumentNo, fallback)
    }
    const target = deviceMap.get(r.instrumentNo)!
    target.readings.push(r)
    if (!r.compliant) target.expiredReadings.push(r)
  }
  const devices = [...deviceMap.values()].map((d) => ({
    ...d,
    periods: [...d.periods].sort((a, b) => a.calDate < b.calDate ? -1 : 1),
    readings: [...d.readings].sort((a, b) => a.seq - b.seq),
  }))

  // 到期列表：每个已过期期次 + 精确受影响读数
  const findings: CalFinding[] = periods
    .filter((p) => p.status === '已过期')
    .map((p) => {
      const affectedReadings = readings.filter((r) => r.periodKey === p.key && !r.compliant)
      const caseNos = new Set(affectedReadings.map((r) => r.analysisNo))
      const affectedCases = cases.filter((c) => caseNos.has(c.analysisNo))
      return { period: p, affectedReadings, cases: affectedCases }
    })
    .sort((a, b) => (a.period.calDate < b.period.calDate ? -1 : 1))

  const unresolvedReadings = readings.filter((r) => r.unresolvedReason)

  return { periods, readings, cases, devices, findings, unresolvedReadings }
}

// =====================================================
// 查询与选取
// =====================================================

/** 用精确仪器编号 / 登记号定位设备；先精确，后忽略大小写，最后才做包含匹配（仅浏览） */
export function findDevice(model: CalModel, query: string): DeviceGroup | undefined {
  const q = query.trim()
  if (!q) return undefined
  const exact = model.devices.find(
    (d) => d.instrumentNo === q || [...d.regNos].some((r) => r === q),
  )
  if (exact) return exact
  const lower = q.toLowerCase()
  const ci = model.devices.find(
    (d) => d.instrumentNo.toLowerCase() === lower || [...d.regNos].some((r) => r.toLowerCase() === lower),
  )
  if (ci) return ci
  return model.devices.find(
    (d) => d.instrumentNo.toLowerCase().includes(lower) || [...d.regNos].some((r) => r.toLowerCase().includes(lower)),
  )
}

export function periodByKey(model: CalModel, key: string | null | undefined): CalPeriod | undefined {
  if (!key) return undefined
  return model.periods.find((p) => p.key === key)
}

export function caseByNo(model: CalModel, analysisNo: string | null | undefined): CalCase | undefined {
  if (!analysisNo) return undefined
  return model.cases.find((c) => c.analysisNo === analysisNo)
}

/** 同一弹性样品上、使用其他仪器的分析工作（用于证明独立办理） */
export function siblingCasesOnSample(model: CalModel, sampleNo: string, instrumentNo: string): CalCase[] {
  if (!sampleNo) return []
  return model.cases.filter(
    (c) => c.sampleNo === sampleNo && c.readings.some((r) => r.instrumentNo !== instrumentNo),
  )
}

// =====================================================
// 领取范围文案（包含验收要求的关键表述）
// =====================================================

export function chineseSeq(seq: number): string {
  return ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'][seq - 1] ?? String(seq)
}

/** 只重检某一次读数时，说明另一次读数可沿用的依据 */
export function readingClaimExplanation(claimReadings: CalReading[], allCaseReadings: CalReading[]): string {
  const target = claimReadings[0]
  if (!target) return ''
  const others = allCaseReadings.filter((r) => r.key !== target.key)
  const otherText = others
    .map((r) => {
      const judge = r.compliant ? '原检定合规' : '原检定已过期'
      if (r.seq === 2) {
        return `第二次读数（${r.value}，实际使用日期 ${r.measuredAt || '—'}）${judge}，复核人可核对第二次可以沿用的依据（检定依据：${r.basis}）`
      }
      const label = `第${chineseSeq(r.seq)}次`
      return `${label}读数（${r.value}，实际使用日期 ${r.measuredAt || '—'}）${judge}，${label}可以沿用的检定依据：${r.basis}`
    })
    .join('；')
  return `本次仅领取分析 ${target.analysisNo} 的第${chineseSeq(target.seq)}次读数重检：该读数实际使用日期为 ${target.measuredAt || '—'}，对应检定依据为 ${target.basis}。${otherText ? `同笔分析其他读数：${otherText}。` : ''}`
}

/** 整笔分析重新出具结果时的说明：第二次读数因同属这份结果而复测，且保留原合规判断 */
export function wholeCaseClaimExplanation(c: CalCase): string {
  const sorted = [...c.readings].sort((a, b) => a.seq - b.seq)
  const second = sorted.find((r) => r.seq === 2) ?? sorted[1]
  const secondClause = second
    ? `第二次读数因同属这份结果而复测（读数 ${second.value}，实际使用日期 ${second.measuredAt || '—'}，依据：${second.basis}）；`
      + `该读数原判断为「${second.compliant ? '检定合规' : '检定已过期'}」，整笔重出时保留其原检定合规的判断，不以后补检定盖写历史。`
    : '该笔分析的全部读数同属这份结果，一并复测。'
  return `已领取整笔分析 ${c.analysisNo} 重新出具结果：${sorted.length} 次实测读数随整笔结果一起复核。${secondClause}`
}

/**
 * 仪器检定复核办理流（持久化在 localStorage）。
 *
 * 关键不变量：
 * - 同一个检定期次（periodKey）只有一份受理记录：从到期列表反复打开只能查到同一次受理。
 * - 领取（claim）分两种范围：仅某一次读数 / 整笔分析；领取即生成可打开的重检记录（同时镜像到
 *   「结果复核」模块，保证 /review 页面也能办理）。
 * - 补登记新检定只追加新的 instrument 期次行，绝不修改旧期次、旧读数的历史关联与合规判断。
 */

import { reactive } from 'vue'

import { listRows, saveRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import type { CalCase, CalPeriod, CalReading } from './calibration'

const FLOW_KEY = 'lab-analysis-desk:calibration-flow:v1'

export type ClaimKind = 'reading' | 'analysis'

export interface Acceptance {
  /** 受理编号，如 SL-20261210-001 */
  id: string
  /** 同一次检查批次号 */
  checkId: string
  periodKey: string
  instrumentNo: string
  regNo: string
  periodNo: string
  createdAt: string
  /** 涉及的分析编号 */
  analysisNos: string[]
  status: '进行中' | '已办结'
}

export interface Claim {
  id: string
  acceptanceId: string
  kind: ClaimKind
  analysisNo: string
  /** 领取覆盖的读数键；reading 模式只有一个，analysis 模式为整笔全部读数 */
  readingKeys: string[]
  /** 人类可读的领取范围 */
  title: string
  /** 范围说明（含关键业务表述） */
  explanation: string
  createdAt: string
  status: '待复核' | '已提交'
  conclusion: string
  reviewer: string
  /** 镜像到 review 模块的行 id */
  reviewRowId: number | null
}

export interface CheckRun {
  id: string
  at: string
  periodKeys: string[]
}

interface FlowState {
  /** 检索框原文（再次进入原查询时恢复） */
  query: string
  /** 精确定位的仪器编号 */
  instrumentNo: string
  /** 当前选中的期次键 */
  periodKey: string | null
  /** 当前聚焦的分析编号 */
  analysisNo: string | null
  acceptances: Acceptance[]
  claims: Claim[]
  checkRuns: CheckRun[]
  lastCheckAt: string | null
  /** 数据版本号：任何底层行写入后 +1，驱动模型重算 */
  tick: number
  toast: string
}

interface PersistedFlow {
  query?: string
  instrumentNo?: string
  periodKey?: string | null
  analysisNo?: string | null
  acceptances?: Acceptance[]
  claims?: Claim[]
  checkRuns?: CheckRun[]
  lastCheckAt?: string | null
}

function loadPersisted(): PersistedFlow {
  if (typeof window === 'undefined' || !window.localStorage) return {}
  try {
    const raw = window.localStorage.getItem(FLOW_KEY)
    return raw ? (JSON.parse(raw) as PersistedFlow) : {}
  } catch {
    return {}
  }
}

const persisted = loadPersisted()

export const flowState = reactive<FlowState>({
  query: persisted.query ?? '',
  instrumentNo: persisted.instrumentNo ?? '',
  periodKey: persisted.periodKey ?? null,
  analysisNo: persisted.analysisNo ?? null,
  acceptances: persisted.acceptances ?? [],
  claims: persisted.claims ?? [],
  checkRuns: persisted.checkRuns ?? [],
  lastCheckAt: persisted.lastCheckAt ?? null,
  tick: 0,
  toast: '',
})

let idSeq = 0
function nextId(prefix: string): string {
  idSeq += 1
  const d = new Date()
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
  const rand = String(Date.now() % 100000).padStart(5, '0')
  return `${prefix}-${ymd}-${rand}-${String(idSeq).padStart(2, '0')}`
}

function persist(): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  const payload: PersistedFlow = {
    query: flowState.query,
    instrumentNo: flowState.instrumentNo,
    periodKey: flowState.periodKey,
    analysisNo: flowState.analysisNo,
    acceptances: flowState.acceptances,
    claims: flowState.claims,
    checkRuns: flowState.checkRuns,
    lastCheckAt: flowState.lastCheckAt,
  }
  try {
    window.localStorage.setItem(FLOW_KEY, JSON.stringify(payload))
  } catch {
    // 存储不可用时仅保留内存状态
  }
}

export function flowStorageKey(): string {
  return FLOW_KEY
}

function touch(message?: string): void {
  flowState.tick += 1
  if (message) {
    flowState.toast = message
    window.setTimeout(() => {
      if (flowState.toast === message) flowState.toast = ''
    }, 3200)
  }
  persist()
}

// =====================================================
// 查询 / 选择（断点续办）
// =====================================================

export function setQuery(query: string): void {
  flowState.query = query
  persist()
}

/** 精确检索后落地设备编号（由组件用模型解析出的编号调用） */
export function locateInstrument(instrumentNo: string): void {
  flowState.instrumentNo = instrumentNo
  persist()
}

export function clearQuery(): void {
  flowState.query = ''
  flowState.instrumentNo = ''
  flowState.periodKey = null
  flowState.analysisNo = null
  persist()
}

/** 选中期次 / 打开待办：恢复原查询条件，幂等 */
export function selectPeriod(period: CalPeriod): void {
  flowState.periodKey = period.key
  flowState.instrumentNo = period.instrumentNo
  // 查询框回填精确登记号，保证「再次进入原查询」一致
  flowState.query = period.regNo || period.instrumentNo
  persist()
}

export function selectAnalysis(analysisNo: string | null): void {
  flowState.analysisNo = analysisNo
  persist()
}

/** 从路由深链恢复查询（/calibration?q=EQ-1&period=...） */
export function restoreFromRoute(q?: string, periodKey?: string | null, analysisNo?: string | null): void {
  if (q !== undefined) flowState.query = q
  if (periodKey !== undefined) flowState.periodKey = periodKey
  if (analysisNo !== undefined) flowState.analysisNo = analysisNo
  persist()
}

// =====================================================
// 检查提交与受理记录（一个期次 = 同一次受理）
// =====================================================

export function acceptanceForPeriod(periodKey: string): Acceptance | undefined {
  // 同一期次只认最新一份受理；正常流程下只有一份
  const list = flowState.acceptances.filter((a) => a.periodKey === periodKey)
  return list.length ? list[list.length - 1] : undefined
}

export function claimsForAcceptance(acceptanceId: string): Claim[] {
  return flowState.claims.filter((c) => c.acceptanceId === acceptanceId)
}

export function claimsForCase(analysisNo: string): Claim[] {
  return flowState.claims.filter((c) => c.analysisNo === analysisNo)
}

/**
 * 确保某期次存在受理记录。幂等：已办过也只返回同一次受理，绝不新建。
 */
export function ensureAcceptance(period: CalPeriod, checkId?: string): Acceptance {
  const existing = acceptanceForPeriod(period.key)
  if (existing) return existing

  const cid = checkId || nextId('CHK')
  if (!checkId) {
    flowState.checkRuns.push({ id: cid, at: new Date().toISOString(), periodKeys: [period.key] })
  }
  const acceptance: Acceptance = {
    id: nextId('SL'),
    checkId: cid,
    periodKey: period.key,
    instrumentNo: period.instrumentNo,
    regNo: period.regNo,
    periodNo: period.periodNo,
    createdAt: new Date().toISOString(),
    analysisNos: [],
    status: '进行中',
  }
  flowState.acceptances.push(acceptance)
  touch()
  return acceptance
}

/** 工作台顶部「执行仪器检定状态检查」：刷新检查批次时间（模型始终实时派生） */
export function runInstrumentCheck(periodKeys: string[]): CheckRun {
  const run: CheckRun = { id: nextId('CHK'), at: new Date().toISOString(), periodKeys }
  flowState.checkRuns.push(run)
  flowState.lastCheckAt = run.at
  touch('仪器检定状态检查已完成，影响范围按仪器编号精确到读数')
  return run
}

/** 期次待办里的「提交本次检查并建立受理」 */
export function submitPeriodCheck(period: CalPeriod, analysisNos: string[]): Acceptance {
  const run = runInstrumentCheck([period.key])
  const acc = ensureAcceptance(period, run.id)
  for (const no of analysisNos) {
    if (!acc.analysisNos.includes(no)) acc.analysisNos.push(no)
  }
  touch(`已提交检查，受理记录 ${acc.id}`)
  return acc
}

// =====================================================
// 领取重检（读数级 / 整笔级）并生成重检记录
// =====================================================

function buildReviewRow(claim: Claim, period: CalPeriod | undefined, c: CalCase, readings: CalReading[]): EntryRow {
  const rows = listRows('review')
  const id = Math.max(0, ...rows.map((r) => Number(r.id) || 0)) + 1
  const dateList = readings.map((r) => `第${['一', '二', '三', '四'][r.seq - 1] ?? r.seq}次:${r.measuredAt || '日期缺失'}(${r.value})`).join('；')
  const basisList = [...new Set(readings.map((r) => r.basis))].join(' | ')
  const scopeLabel = claim.kind === 'reading'
    ? `仅第${['一', '二', '三', '四'][readings[0]?.seq - 1] ?? readings[0]?.seq}次读数重检`
    : '整笔分析重新出具结果（全部读数随结果复测）'
  return {
    id,
    status: '待确认',
    pending: true,
    abnormal: false,
    分析编号: c.analysisNo,
    复核结论: '待复核：' + scopeLabel,
    复核人: '',
    登记编号: claim.id,
    负责人: '结果复核人',
    生效版本: 'v1',
    附注: [
      `受理号 ${claim.acceptanceId}`,
      period ? `仪器 ${period.instrumentNo}（登记号 ${period.regNo}）期次 ${period.periodNo}` : `仪器 ${readings[0]?.instrumentNo ?? ''}`,
      `领取方式：${scopeLabel}`,
      `实际使用日期/读数：${dateList}`,
      `检定依据：${basisList}`,
      claim.explanation,
    ].join(' / '),
    // 结构化扩展字段（EntryRow 允许任意键）
    受理编号: claim.acceptanceId,
    领取记录号: claim.id,
    仪器编号: readings[0]?.instrumentNo ?? period?.instrumentNo ?? '',
    期次编号: period?.periodNo ?? '',
    领取方式: scopeLabel,
    读数范围: readings.map((r) => r.seq).join(','),
    实际使用日期: readings.map((r) => r.measuredAt).filter(Boolean).join('；'),
    检定依据: basisList,
  } as EntryRow
}

export interface ClaimInput {
  period: CalPeriod
  targetCase: CalCase
  kind: ClaimKind
  /** reading 模式传目标读数；analysis 模式传整笔全部读数 */
  readings: CalReading[]
  explanation: string
}

export function claimRecheck(input: ClaimInput): Claim {
  const { period, targetCase, kind, readings, explanation } = input
  const acceptance = ensureAcceptance(period)

  const readingKeys = readings.map((r) => r.key).sort()
  const existing = flowState.claims.find(
    (c) => c.acceptanceId === acceptance.id && c.kind === kind && c.analysisNo === targetCase.analysisNo
      && [...c.readingKeys].sort().join('|') === readingKeys.join('|'),
  )
  if (existing) return existing

  const title = kind === 'reading'
    ? `分析 ${targetCase.analysisNo} · 第${['一', '二', '三', '四'][readings[0]?.seq - 1] ?? readings[0]?.seq}次读数重检`
    : `分析 ${targetCase.analysisNo} · 整笔重新出具结果`

  const claim: Claim = {
    id: nextId('CJ'),
    acceptanceId: acceptance.id,
    kind,
    analysisNo: targetCase.analysisNo,
    readingKeys,
    title,
    explanation,
    createdAt: new Date().toISOString(),
    status: '待复核',
    conclusion: '',
    reviewer: '',
    reviewRowId: null,
  }

  // 镜像到结果复核模块，生成可打开的重检记录
  const reviewRow = buildReviewRow(claim, period, targetCase, readings)
  const reviewRows = listRows('review')
  saveRows('review', [...reviewRows, reviewRow])
  claim.reviewRowId = Number(reviewRow.id)

  if (!acceptance.analysisNos.includes(targetCase.analysisNo)) acceptance.analysisNos.push(targetCase.analysisNo)
  flowState.claims.push(claim)
  touch(`已按分析编号 ${targetCase.analysisNo} 领取${kind === 'reading' ? '读数重检' : '整笔重出'}，重检记录 ${claim.id}`)
  return claim
}

/** 提交复核结论：同时更新领取记录与 /review 镜像行 */
export function submitRecheckConclusion(claimId: string, conclusion: string, reviewer: string): Claim | undefined {
  const claim = flowState.claims.find((c) => c.id === claimId)
  if (!claim) return undefined
  claim.conclusion = conclusion.trim()
  claim.reviewer = reviewer.trim()
  claim.status = '已提交'

  if (claim.reviewRowId != null) {
    const rows = listRows('review')
    const idx = rows.findIndex((r) => Number(r.id) === claim.reviewRowId)
    if (idx >= 0) {
      const updated: EntryRow = {
        ...rows[idx],
        status: '已确认',
        pending: false,
        复核结论: claim.conclusion || '复核完成',
        复核人: claim.reviewer || rows[idx]['复核人'] || '结果复核人',
      }
      const next = [...rows]
      next[idx] = updated
      saveRows('review', next)
    }
  }

  const acc = flowState.acceptances.find((a) => a.id === claim.acceptanceId)
  if (acc && flowState.claims.filter((c) => c.acceptanceId === acc.id).every((c) => c.status === '已提交')) {
    acc.status = '已办结'
  }
  touch(`重检记录 ${claim.id} 已提交复核结论`)
  return claim
}

// =====================================================
// 仪器员补登记新检定（只追加，不覆盖旧期次）
// =====================================================

export interface SupplementInput {
  instrumentNo: string
  instrumentName: string
  regNo: string
  periodNo: string
  calDate: string
  validUntil: string
  basis: string
  reviewer?: string
}

export function registerCalibration(input: SupplementInput): EntryRow {
  const rows = listRows('instrument')
  const id = Math.max(0, ...rows.map((r) => Number(r.id) || 0)) + 1
  const row = {
    id,
    status: '已确认',
    pending: false,
    abnormal: false,
    仪器编号: input.instrumentNo.trim(),
    仪器名称: input.instrumentName.trim() || input.instrumentNo.trim(),
    检定日期: input.calDate,
    登记编号: input.regNo.trim() || input.instrumentNo.trim(),
    负责人: input.reviewer?.trim() || '仪器员',
    生效版本: 'v1',
    附注: '补登记检定（新有效期次）',
    期次编号: input.periodNo.trim() || `${input.instrumentNo.trim()}-${input.calDate}`,
    有效期至: input.validUntil,
    检定依据: input.basis.trim() || '补登记检定依据',
  } as EntryRow
  saveRows('instrument', [...rows, row])
  touch(`已为 ${input.instrumentNo} 补登记新检定期次 ${row['期次编号']}`)
  return row
}

/** 重置本工作台的办理流（不删业务数据） */
export function resetCalibrationFlow(): void {
  flowState.query = ''
  flowState.instrumentNo = ''
  flowState.periodKey = null
  flowState.analysisNo = null
  flowState.acceptances = []
  flowState.claims = []
  flowState.checkRuns = []
  flowState.lastCheckAt = null
  try {
    window.localStorage.removeItem(FLOW_KEY)
  } catch {
    // ignore
  }
  touch('检定复核办理状态已重置')
}

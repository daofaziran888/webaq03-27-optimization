// @ts-nocheck
/**
 * 仪器检定状态按编号精确关联的领域断言：
 * - EQ-1/EQ-2 同名时以编号/登记号定位
 * - 同一仪器两次检定的历史关联不被新检定盖掉
 * - 一笔分析两次实测：第一次过期、第二次新检定合规
 * - 检查影响范围只含精确命中的过期读数，其他仪器/合规读数不受影响
 */

import { describe, it, expect, beforeEach } from 'vitest'
import { saveRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  buildCalibrationModel,
  findDevice,
  readingClaimExplanation,
  wholeCaseClaimExplanation,
  siblingCasesOnSample,
  addDays,
  formatDay,
  todayDay,
} from './calibration'
import { checkInstrumentCalibration } from './cross-module'

function makeRow(overrides: Record<string, unknown> & { id: number }): EntryRow {
  return { status: '已确认', pending: false, abnormal: false, ...overrides } as EntryRow
}

function iso(offsetDays: number): string {
  return formatDay(addDays(todayDay(), offsetDays))
}

function seedScenario(withNewCalibration = true) {
  const instruments: EntryRow[] = [
    makeRow({
      id: 101, '仪器编号': 'EQ-1', '仪器名称': '气相色谱仪', '登记编号': 'EQ-1',
      '检定日期': iso(-700), '有效期至': iso(-35), '期次编号': 'P1-OLD',
      '检定依据': '旧规程；证书 P1',
    }),
    makeRow({
      id: 102, '仪器编号': 'EQ-2', '仪器名称': '气相色谱仪', '登记编号': 'REG-EQ2',
      '检定日期': iso(-120), '有效期至': iso(245), '期次编号': 'P2-EQ2',
      '检定依据': '新规程；证书 EQ2',
    }),
  ]
  if (withNewCalibration) {
    instruments.push(makeRow({
      id: 103, '仪器编号': 'EQ-1', '仪器名称': '气相色谱仪', '登记编号': 'EQ-1',
      '检定日期': iso(-5), '有效期至': iso(360), '期次编号': 'P2-NEW',
      '检定依据': '新规程；证书 P2-NEW',
    }))
  }
  saveRows('instrument', instruments)
  saveRows('analysis', [
    makeRow({ id: 1, '样品编号': 'S-DUAL', '登记编号': 'ANAL-DUAL', '分析编号': 'ANAL-DUAL', '检测值': '12.48' }),
    makeRow({ id: 2, '样品编号': 'S-DUAL', '登记编号': 'ANAL-EQ2', '分析编号': 'ANAL-EQ2', '检测值': '12.40' }),
  ])
  saveRows('cal_reading', [
    makeRow({ id: 1, '分析编号': 'ANAL-DUAL', '样品编号': 'S-DUAL', '读数序号': '1', '读数': '12.48', '实际使用日期': iso(-20), '仪器编号': 'EQ-1' }),
    makeRow({ id: 2, '分析编号': 'ANAL-DUAL', '样品编号': 'S-DUAL', '读数序号': '2', '读数': '12.51', '实际使用日期': iso(-2), '仪器编号': 'EQ-1' }),
    makeRow({ id: 3, '分析编号': 'ANAL-EQ2', '样品编号': 'S-DUAL', '读数序号': '1', '读数': '12.40', '实际使用日期': iso(-1), '仪器编号': 'EQ-2' }),
  ])
  // 清空可能干扰的其他模块
  for (const key of ['sample', 'project', 'curve', 'qc', 'parallel', 'blank', 'solution', 'room', 'waste', 'reagent', 'review', 'handover', 'clean', 'report', 'archive', 'trace']) {
    saveRows(key, [])
  }
}

beforeEach(() => seedScenario(true))

describe('编号定位与同名设备', () => {
  it('EQ-1 与 EQ-2 同名但按编号分成两个设备', () => {
    const model = buildCalibrationModel()
    expect(model.devices.map((d) => d.instrumentNo).sort()).toEqual(['EQ-1', 'EQ-2'])
    const eq1 = model.devices.find((d) => d.instrumentNo === 'EQ-1')!
    const eq2 = model.devices.find((d) => d.instrumentNo === 'EQ-2')!
    expect(eq1.instrumentName).toBe(eq2.instrumentName)
    expect(eq1.periods).toHaveLength(2)
    expect(eq2.periods).toHaveLength(1)
  })

  it('精确登记号与仪器编号都能定位到设备，名称不参与路由', () => {
    const model = buildCalibrationModel()
    expect(findDevice(model, 'EQ-1')?.instrumentNo).toBe('EQ-1')
    expect(findDevice(model, 'REG-EQ2')?.instrumentNo).toBe('EQ-2')
    expect(findDevice(model, '气相色谱仪')).toBeUndefined()
  })
})

describe('两次检定与两次实测的时间判定', () => {
  it('新检定生效后，第二次读数合规且仍关联新期次；第一次读数保持过期并关联旧期次', () => {
    const model = buildCalibrationModel()
    const dual = model.cases.find((c) => c.analysisNo === 'ANAL-DUAL')!
    const [r1, r2] = [...dual.readings].sort((a, b) => a.seq - b.seq)
    expect(r1.compliant).toBe(false)
    expect(r1.periodKey).toBe('instrument:101')
    expect(r1.basis).toContain('P1')
    expect(r2.compliant).toBe(true)
    expect(r2.periodKey).toBe('instrument:103')
    expect(r2.basis).toContain('P2-NEW')
  })

  it('补登记前第二次读数只能命中旧期次并判过期；补登记后实时改判但不影响第一次', () => {
    seedScenario(false)
    const before = buildCalibrationModel()
    const r2Before = before.cases.find((c) => c.analysisNo === 'ANAL-DUAL')!.readings.find((r) => r.seq === 2)!
    expect(r2Before.compliant).toBe(false)
    expect(r2Before.periodKey).toBe('instrument:101')

    seedScenario(true) // 模拟仪器员补登记新检定（追加行）
    const after = buildCalibrationModel()
    const dual = after.cases.find((c) => c.analysisNo === 'ANAL-DUAL')!
    const r1 = dual.readings.find((r) => r.seq === 1)!
    const r2 = dual.readings.find((r) => r.seq === 2)!
    expect(r1.compliant).toBe(false)
    expect(r1.periodKey).toBe('instrument:101') // 旧关联不被盖掉
    expect(r2.compliant).toBe(true)
    expect(r2.periodKey).toBe('instrument:103')
  })

  it('到期检查的影响范围只含 EQ-1 第一次读数，不含 EQ-2 与 EQ-1 第二次合规读数', () => {
    const model = buildCalibrationModel()
    const p1 = model.periods.find((p) => p.key === 'instrument:101')!
    const finding = model.findings.find((f) => f.period.key === p1.key)!
    const nos = finding.affectedReadings.map((r) => `${r.analysisNo}#${r.seq}`)
    expect(nos).toEqual(['ANAL-DUAL#1'])
    expect(finding.cases.map((c) => c.analysisNo)).toEqual(['ANAL-DUAL'])
  })

  it('旧的跨模块检查仍产出到期检查项，但 affectedRowIds 精确到受影响分析', () => {
    const checks = checkInstrumentCalibration()
    const old = checks.filter((c) => c.triggerRowId === 101)
    expect(old).toHaveLength(1)
    expect(old[0].ok).toBe(false)
    expect(old[0].detail).toContain('已超过')
    expect(old[0].affectedRowIds).toEqual([1])
    expect(old[0].calibration?.instrumentNo).toBe('EQ-1')
    // EQ-2 检定有效（-120 天），不应产生检查
    expect(checks.some((c) => c.triggerRowId === 102)).toBe(false)
    // 新 EQ-1 期次 5 天前，不应产生检查
    expect(checks.some((c) => c.triggerRowId === 103)).toBe(false)
  })
})

describe('领取范围文案', () => {
  it('只重检第一次时说明第二次可沿用的依据', () => {
    const model = buildCalibrationModel()
    const c = model.cases.find((x) => x.analysisNo === 'ANAL-DUAL')!
    const r1 = c.readings.find((r) => r.seq === 1)!
    const text = readingClaimExplanation([r1], c.readings)
    expect(text).toContain('第一次读数')
    expect(text).toContain('实际使用日期')
    expect(text).toContain('第二次读数')
    expect(text).toContain('第二次可以沿用的依据')
    expect(text).toContain('P2-NEW')
  })

  it('整笔重出说明第二次读数因同属这份结果而复测，并保留合规判断', () => {
    const model = buildCalibrationModel()
    const c = model.cases.find((x) => x.analysisNo === 'ANAL-DUAL')!
    const text = wholeCaseClaimExplanation(c)
    expect(text).toContain('第二次读数因同属这份结果而复测')
    expect(text).toContain('保留其原检定合规的判断')
    expect(text).toContain('P2-NEW')
  })

  it('同样品 EQ-2 的工作被识别为其他仪器独立工作', () => {
    const model = buildCalibrationModel()
    const c = model.cases.find((x) => x.analysisNo === 'ANAL-DUAL')!
    const siblings = siblingCasesOnSample(model, c.sampleNo, 'EQ-1')
    expect(siblings.map((s) => s.analysisNo)).toContain('ANAL-EQ2')
  })
})

describe('兼容不同播种结构', () => {
  function clearAll() {
    for (const key of ['sample', 'project', 'reagent', 'instrument', 'analysis', 'curve', 'qc', 'blank',
      'parallel', 'solution', 'room', 'waste', 'review', 'handover', 'clean', 'report', 'archive', 'trace',
      'cal_reading', 'readings', 'calibration']) {
      saveRows(key, [])
    }
  }

  it('分析行自带仪器/日期字段 + 扁平第二次读数字段也能解析出两次实测', () => {
    clearAll()
    saveRows('instrument', [
      makeRow({ id: 1, '仪器编号': 'EQ-1', '仪器名称': '气相色谱仪', '登记编号': 'EQ-1', '检定日期': '2025-01-10', '有效期至': '2026-01-10', '检定依据': '旧证书' }),
      makeRow({ id: 2, '仪器编号': 'EQ-1', '仪器名称': '气相色谱仪', '登记编号': 'EQ-1', '检定日期': '2026-12-05', '有效期至': '2027-12-05', '检定依据': '新证书' }),
    ])
    saveRows('analysis', [
      makeRow({
        id: 1, '样品编号': 'S1', '登记编号': 'ANAL-X', '分析编号': 'ANAL-X', '检测值': '12.48',
        '仪器编号': 'EQ-1', '实际使用日期': '2026-03-15',
        '第二次读数': '12.51', '第二次实测日期': '2026-12-08',
      }),
    ])
    const model = buildCalibrationModel()
    const c = model.cases.find((x) => x.analysisNo === 'ANAL-X')!
    expect(c.readings).toHaveLength(2)
    const [r1, r2] = [...c.readings].sort((a, b) => a.seq - b.seq)
    expect(r1.compliant).toBe(false)
    expect(r1.basis).toContain('旧证书')
    expect(r2.compliant).toBe(true)
    expect(r2.basis).toContain('新证书')
  })

  it('仪器行内嵌检定记录数组时展开为多个期次', () => {
    clearAll()
    saveRows('instrument', [
      makeRow({
        id: 1, '仪器编号': 'EQ-9', '仪器名称': '同名仪', '登记编号': 'REG-9',
        检定记录: [
          { 期次编号: 'C1', 检定日期: '2024-01-01', 有效期至: '2025-01-01', 检定依据: 'B1' },
          { 期次编号: 'C2', 检定日期: '2026-12-01', 有效期至: '2027-12-01', 检定依据: 'B2' },
        ],
      }),
    ])
    const model = buildCalibrationModel()
    const eq9 = model.devices.find((d) => d.instrumentNo === 'EQ-9')!
    expect(eq9.periods.map((p) => p.periodNo).sort()).toEqual(['C1', 'C2'])
    expect(findDevice(model, 'REG-9')?.instrumentNo).toBe('EQ-9')
  })

  it('读数用登记编号引用仪器时归一到规范仪器编号并正确判定', () => {
    clearAll()
    saveRows('instrument', [
      makeRow({ id: 1, '仪器编号': 'EQ-1', '仪器名称': '气相色谱仪', '登记编号': 'DJ-EQ1', '检定日期': '2025-01-10', '有效期至': '2026-01-10', '检定依据': '旧证书' }),
      makeRow({ id: 2, '仪器编号': 'EQ-1', '仪器名称': '气相色谱仪', '登记编号': 'DJ-EQ1', '检定日期': '2026-12-05', '有效期至': '2027-12-05', '检定依据': '新证书' }),
    ])
    saveRows('analysis', [
      makeRow({ id: 1, '样品编号': 'S1', '登记编号': 'ANAL-R', '分析编号': 'ANAL-R', '检测值': '9.9' }),
    ])
    saveRows('cal_reading', [
      makeRow({ id: 1, '分析编号': 'ANAL-R', '读数序号': '1', '读数': '9.9', '实际使用日期': '2026-03-15', '登记编号': 'DJ-EQ1' }),
      makeRow({ id: 2, '分析编号': 'ANAL-R', '读数序号': '2', '读数': '10.0', '实际使用日期': '2026-12-08', '登记编号': 'DJ-EQ1' }),
    ])
    const model = buildCalibrationModel()
    const c = model.cases.find((x) => x.analysisNo === 'ANAL-R')!
    expect(c.readings).toHaveLength(2)
    const [r1, r2] = [...c.readings].sort((a, b) => a.seq - b.seq)
    expect(r1.instrumentNo).toBe('EQ-1')
    expect(r1.compliant).toBe(false)
    expect(r2.instrumentNo).toBe('EQ-1')
    expect(r2.compliant).toBe(true)
  })
})

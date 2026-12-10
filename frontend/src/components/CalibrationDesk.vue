<template>
  <section class="cal-desk" data-testid="calibration-desk" :class="{ embedded }">
    <header class="cal-desk-head">
      <div>
        <h2 v-if="!embedded" class="cal-desk-title">仪器检定复核工作台</h2>
        <h3 v-else class="cal-desk-title embedded-title">仪器检定状态与待办</h3>
        <p class="cal-desk-desc">
          按具体仪器编号 / 登记号定位检定期次与待复核分析；EQ-1、EQ-2 同名时以编号为准，其他仪器在相同样品上的工作独立办理。
        </p>
      </div>
      <button class="btn" type="button" data-testid="cal-open-supplement" @click="openSupplement">
        补登记新检定
      </button>
    </header>

    <!-- 精确检索：编号 / 登记号 -->
    <form class="cal-query-bar" data-testid="cal-query-bar" @submit.prevent="applyQuery">
      <label class="cal-query-field">
        <span>仪器编号 / 登记号（精确）</span>
        <input
          v-model="flowState.query"
          type="search"
          data-testid="cal-number-input"
          placeholder="如 EQ-1 或精确登记号"
          aria-label="精确仪器编号或登记号"
        />
      </label>
      <button class="btn primary" type="submit" data-testid="cal-query-submit">定位设备</button>
      <button class="btn ghost" type="button" data-testid="cal-query-clear" @click="resetQuery">全部到期</button>
    </form>

    <p v-if="flowState.toast" class="cal-toast" role="status" data-testid="cal-toast">{{ flowState.toast }}</p>

    <!-- 仪器检定状态（精确筛选后位于页顶近 900px 内） -->
    <div class="cal-status-card" data-testid="instrument-calibration-status">
      <template v-if="device">
        <div class="cal-device-line" data-testid="cal-device-line">
          <strong class="cal-device-no" data-testid="cal-device-no">{{ device.instrumentNo }}</strong>
          <span class="cal-device-name">设备名称：{{ device.instrumentName }}</span>
          <span class="cal-device-reg">登记号：{{ regText(device) }}</span>
        </div>
        <p class="cal-device-note">
          同名设备按编号区分；本卡片只汇总编号 <strong>{{ device.instrumentNo }}</strong> 的检定期次与读数。
        </p>
        <div class="cal-period-cards">
          <article
            v-for="p in device.periods"
            :key="p.key"
            class="cal-period-card"
            :class="`status-${p.status}`"
            :data-testid="`cal-period-card-${p.instrumentNo}-${p.periodNo}`"
          >
            <header class="cal-period-head">
              <span class="cal-period-no">期次 {{ p.periodNo }}</span>
              <span class="cal-badge" :class="badgeClass(p.status)">{{ p.status }}</span>
            </header>
            <dl class="cal-period-meta">
              <dt>检定日期</dt><dd>{{ p.calDate }}</dd>
              <dt>有效期至</dt><dd>{{ p.validUntil }}</dd>
              <dt>检定依据</dt><dd class="cal-basis-text">{{ p.basis }}</dd>
            </dl>
            <div class="cal-period-actions">
              <button
                class="btn primary"
                type="button"
                :data-testid="`open-period-${p.slug}`"
                @click="openPeriod(p)"
              >
                选择期次 · 打开待办
              </button>
            </div>
          </article>
          <p v-if="!device.periods.length" class="cal-empty">该编号下暂无检定期次记录，可先补登记检定。</p>
        </div>
        <div class="cal-device-summary" data-testid="cal-device-summary">
          该编号共 {{ device.readings.length }} 条实测读数，其中使用时检定过期
          {{ device.expiredReadings.length }} 条；涉及分析
          {{ new Set(device.expiredReadings.map((r) => r.analysisNo)).size }} 笔。
        </div>
      </template>
      <template v-else>
        <p class="cal-empty" data-testid="cal-status-hint">
          输入精确仪器编号或登记号后点击「定位设备」。例如 EQ-1 与 EQ-2 名称相同，也会按编号分别列出期次与待办。
        </p>
      </template>
    </div>

    <!-- 到期列表（全部过期期次） -->
    <section class="cal-expiry-list" data-testid="cal-expiry-list">
      <header class="cal-section-head">
        <h3>到期检定期次列表</h3>
        <button class="btn" type="button" data-testid="cal-run-check" @click="runCheck">
          执行仪器检定状态检查
        </button>
      </header>
      <p v-if="flowState.lastCheckAt" class="cal-check-time">
        最近检查：{{ formatTime(flowState.lastCheckAt) }}（范围按仪器编号精确到读数）
      </p>
      <div v-if="model.findings.length" class="cal-expiry-items">
        <article
          v-for="f in model.findings"
          :key="f.period.key"
          class="cal-expiry-item"
          :class="{ active: flowState.periodKey === f.period.key }"
          :data-testid="`expiry-item-${f.period.slug}`"
        >
          <div class="cal-expiry-main">
            <div class="cal-expiry-title">
              <strong>{{ f.period.instrumentNo }}</strong>
              <span class="cal-expiry-name">（{{ f.period.instrumentName }}，登记号 {{ f.period.regNo }}）</span>
              <span class="cal-period-tag">期次 {{ f.period.periodNo }}</span>
            </div>
            <div class="cal-expiry-meta">
              检定 {{ f.period.calDate }} · 有效期至 {{ f.period.validUntil }} · 依据：{{ f.period.basis }}
            </div>
            <div class="cal-expiry-scope" :data-testid="`expiry-scope-${f.period.slug}`">
              精确影响 {{ f.affectedReadings.length }} 条读数 / {{ f.cases.length }} 笔分析；
              不包含其他仪器编号与合规读数。
            </div>
          </div>
          <button
            class="btn primary"
            type="button"
            :data-testid="`select-period-${f.period.slug}`"
            @click="openPeriod(f.period)"
          >
            选中期次并打开待办
          </button>
        </article>
      </div>
      <p v-else class="cal-empty" data-testid="cal-expiry-empty">当前没有已过期的检定期次。</p>
      <p v-if="model.unresolvedReadings.length" class="cal-unresolved" data-testid="cal-unresolved">
        另有 {{ model.unresolvedReadings.length }} 条读数缺少可追溯的检定日期/编号关联，需仪器员核对。
      </p>
    </section>

    <!-- 选中 期次 的复核待办 -->
    <section v-if="selectedPeriod" class="cal-todo" id="cal-todo" data-testid="cal-todo">
      <header class="cal-section-head cal-todo-head">
        <div>
          <h3>结果复核待办：{{ selectedPeriod.instrumentNo }} · 期次 {{ selectedPeriod.periodNo }}</h3>
          <p class="cal-todo-sub">
            事项包含每条读数的<strong>实际使用日期</strong>与对应的<strong>检定依据</strong>；领取后在结果复核办理。
          </p>
        </div>
      </header>

      <!-- 受理记录（同一次检查 = 同一份受理；重复打开只查同一条） -->
      <div class="cal-acceptance-card" data-testid="acceptance-card">
        <template v-if="acceptance">
          <div class="cal-acceptance-line" data-testid="acceptance-record">
            <span class="cal-acc-id">受理记录 {{ acceptance.id }}</span>
            <span>检查批次 {{ acceptance.checkId }}</span>
            <span class="cal-badge" :class="acceptance.status === '已办结' ? 'ok' : 'warn'">{{ acceptance.status }}</span>
            <span>建立于 {{ formatTime(acceptance.createdAt) }}</span>
          </div>
          <div class="cal-acceptance-actions">
            <button class="link" type="button" data-testid="open-acceptance-claims" @click="showAcceptanceClaims(acceptance.id)">
              查看本次受理的重检记录（{{ acceptanceClaims.length }}）
            </button>
          </div>
        </template>
        <template v-else>
          <p class="cal-acceptance-empty">该期次尚未提交检查受理。</p>
          <button class="btn primary" type="button" data-testid="submit-period-check" @click="submitPeriodCheck">
            提交本次检查并建立受理记录
          </button>
        </template>
      </div>

      <!-- 按分析编号领取 -->
      <form class="cal-claim-by-no" data-testid="claim-by-number-bar" @submit.prevent="claimByNumber">
        <label>
          <span>按分析编号领取</span>
          <input v-model="claimNumber" data-testid="claim-analysis-input" placeholder="输入分析编号，如 ANAL-2026-0001" />
        </label>
        <label>
          <span>领取范围</span>
          <select v-model="claimScope" data-testid="claim-scope-select">
            <option value="first-reading">只领取第一次读数重检</option>
            <option value="whole">领取整笔分析重新出具结果</option>
          </select>
        </label>
        <button class="btn primary" type="submit" data-testid="claim-by-number">领取待复核内容</button>
      </form>

      <!-- 待办分析笔：过期范围的笔 + 所选期次关联的全部读数笔（含合规的其他仪器工作） -->
      <article
        v-for="c in displayCases"
        :key="c.analysisNo"
        class="cal-case-card"
        :data-testid="`todo-case-${c.analysisNo}`"
      >
        <header class="cal-case-head">
          <h4>分析编号 {{ c.analysisNo }}</h4>
          <span class="cal-case-sample">样品编号 {{ c.sampleNo || '—' }}</span>
          <span class="cal-case-count">{{ c.readings.length }} 次实测</span>
        </header>

        <div class="cal-reading-table-wrap">
          <table class="cal-reading-table">
            <thead>
              <tr>
                <th>实测次序</th><th>独立读数</th><th>实际使用日期</th><th>仪器编号</th><th>检定依据</th><th>原检定判断</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="r in c.readings"
                :key="r.key"
                :data-testid="`reading-row-${c.analysisNo}-${r.seq}`"
                :class="{ 'reading-expired': !r.compliant }"
              >
                <td>第{{ chineseSeq(r.seq) }}次实测</td>
                <td class="cal-reading-value">{{ r.value }}</td>
                <td>{{ r.measuredAt || '—' }}</td>
                <td>{{ r.instrumentNo }}</td>
                <td class="cal-basis-text">{{ r.basis }}</td>
                <td>
                  <span class="cal-badge" :class="r.compliant ? 'ok' : 'bad'" :data-testid="`reading-judge-${c.analysisNo}-${r.seq}`">
                    {{ r.compliant ? '检定合规' : '检定已过期' }}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- 同一样品上其他仪器的独立工作 -->
        <div v-if="siblingsOf(c).length" class="cal-siblings" data-testid="sibling-instruments">
          <span class="cal-siblings-label">同一样品上其他仪器的工作（独立办理）：</span>
          <button
            v-for="s in siblingsOf(c)"
            :key="s.analysisNo"
            class="link cal-sibling-link"
            type="button"
            :data-testid="`sibling-locate-${firstInstrument(s)}`"
            @click="locateSibling(s)"
          >
            {{ s.analysisNo }} · {{ firstInstrument(s) }}（{{ judgeSummary(s) }}）
          </button>
        </div>

        <div class="cal-claim-actions">
          <button
            class="btn primary"
            type="button"
            :data-testid="`claim-reading-first-${c.analysisNo}`"
            @click="claimFirstReading(c)"
          >
            只领取第一次读数重检
          </button>
          <button
            class="btn"
            type="button"
            :data-testid="`claim-whole-${c.analysisNo}`"
            @click="claimWhole(c)"
          >
            领取整笔分析重新出具结果
          </button>
          <button
            class="btn ghost"
            type="button"
            :data-testid="`open-recheck-${c.analysisNo}`"
            @click="openCaseRechecks(c)"
          >
            打开重检记录（{{ caseClaims(c).length }}）
          </button>
        </div>

        <div
          v-for="cl in caseClaims(c)"
          :key="cl.id"
          class="cal-claim-note"
          :data-testid="`claim-note-${cl.id}`"
        >
          <div class="cal-claim-note-head">
            <strong>{{ cl.title }}</strong>
            <span class="cal-badge" :class="cl.status === '已提交' ? 'ok' : 'warn'">{{ cl.status }}</span>
            <button class="link" type="button" :data-testid="`open-recheck-record-${cl.id}`" @click="openClaimRecord(cl.id)">
              打开重检记录
            </button>
          </div>
          <p class="cal-claim-explanation">{{ cl.explanation }}</p>
          <p v-if="cl.conclusion" class="cal-claim-conclusion">复核结论：{{ cl.conclusion }}（{{ cl.reviewer }}）</p>
        </div>
      </article>

      <p v-if="!displayCases.length" class="cal-empty" data-testid="todo-empty">
        该期次下没有关联的实测读数；补登记新检定后，符合要求的检测不会被旧警示拦截。
      </p>
    </section>

    <footer class="cal-desk-foot">
      <button class="link cal-reset-link" type="button" data-testid="cal-reset-flow" @click="resetFlow">
        重置本工作台办理状态（不删除业务数据）
      </button>
    </footer>

    <!-- 补登记新检定弹窗 -->
    <div v-if="showSupplement" class="modal-backdrop" data-testid="supplement-modal" @click.self="showSupplement = false">
      <form class="modal cal-modal" data-testid="supplement-form" @submit.prevent="submitSupplement">
        <h3>补登记新的有效检定</h3>
        <p class="cal-modal-tip">追加一份新期次检定；旧期次与历史读数的关联保持不变，不会被新检定盖掉。</p>
        <label class="create-field">
          <span>仪器编号（精确）</span>
          <input v-model="supplement.instrumentNo" data-testid="supplement-instrument-no" required />
        </label>
        <label class="create-field">
          <span>仪器名称（可与其他编号同名）</span>
          <input v-model="supplement.instrumentName" data-testid="supplement-instrument-name" required />
        </label>
        <label class="create-field">
          <span>登记编号</span>
          <input v-model="supplement.regNo" data-testid="supplement-reg-no" />
        </label>
        <label class="create-field">
          <span>期次编号 / 检定证书号</span>
          <input v-model="supplement.periodNo" data-testid="supplement-period-no" required />
        </label>
        <div class="cal-form-row">
          <label class="create-field">
            <span>检定日期</span>
            <input v-model="supplement.calDate" type="date" data-testid="supplement-cal-date" required />
          </label>
          <label class="create-field">
            <span>有效期至</span>
            <input v-model="supplement.validUntil" type="date" data-testid="supplement-valid-until" required />
          </label>
        </div>
        <label class="create-field">
          <span>检定依据（规程 / 证书号）</span>
          <input v-model="supplement.basis" data-testid="supplement-basis" required placeholder="如 JJG 700-2016；证书号 …" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" data-testid="supplement-cancel" @click="showSupplement = false">取消</button>
          <button class="btn primary" type="submit" data-testid="submit-supplement">登记有效检定</button>
        </div>
      </form>
    </div>

    <!-- 重检记录弹窗 -->
    <div v-if="recheckModalOpen" class="modal-backdrop" data-testid="recheck-modal" @click.self="closeRecheckModal">
      <div class="modal cal-modal cal-recheck-modal">
        <header class="cal-recheck-head">
          <h3>重检记录</h3>
          <button class="link" type="button" data-testid="recheck-close" @click="closeRecheckModal">关闭</button>
        </header>

        <div v-if="activeClaim" class="cal-recheck-detail" :data-testid="`recheck-detail-${activeClaim.id}`">
          <p><strong>领取范围：</strong>{{ activeClaim.title }}</p>
          <p><strong>受理记录：</strong>{{ activeClaim.acceptanceId }}　<strong>状态：</strong>{{ activeClaim.status }}</p>
          <p class="cal-claim-explanation">{{ activeClaim.explanation }}</p>
          <div class="cal-recheck-readings">
            <p v-for="r in activeClaimReadings" :key="r.key" class="cal-recheck-reading">
              第{{ chineseSeq(r.seq) }}次读数 {{ r.value }} · 实际使用日期 {{ r.measuredAt || '—' }} ·
              仪器 {{ r.instrumentNo }} · 检定依据 {{ r.basis }} ·
              <span class="cal-badge" :class="r.compliant ? 'ok' : 'bad'">{{ r.compliant ? '检定合规' : '检定已过期' }}</span>
            </p>
          </div>
          <form class="cal-conclusion-form" data-testid="recheck-conclusion-form" @submit.prevent="submitConclusion">
            <label class="create-field">
              <span>复核结论</span>
              <textarea v-model="conclusionDraft" rows="3" data-testid="recheck-conclusion" placeholder="填写复核结论"></textarea>
            </label>
            <label class="create-field">
              <span>复核人</span>
              <input v-model="reviewerDraft" data-testid="recheck-reviewer" placeholder="复核人姓名" />
            </label>
            <div class="page-actions">
              <button class="btn primary" type="submit" data-testid="submit-recheck-conclusion">提交复核结论</button>
            </div>
          </form>
        </div>

        <div v-else class="cal-recheck-list" data-testid="recheck-list">
          <p class="cal-modal-tip">该分析尚未生成领取重检记录，可在待办中选择领取范围。</p>
          <div v-for="cl in modalClaims" :key="cl.id" class="cal-recheck-record" :data-testid="`recheck-record-${cl.id}`">
            <div class="cal-recheck-record-head">
              <strong>{{ cl.title }}</strong>
              <span class="cal-badge" :class="cl.status === '已提交' ? 'ok' : 'warn'">{{ cl.status }}</span>
            </div>
            <p class="cal-claim-explanation">{{ cl.explanation }}</p>
            <button class="btn primary" type="button" :data-testid="`recheck-open-${cl.id}`" @click="openClaimRecord(cl.id)">
              打开办理
            </button>
          </div>
          <p v-if="!modalClaims.length" class="cal-empty">暂无重检记录。</p>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute } from 'vue-router'

import { subscribeEntryChanges, subscribeRowChanges } from '@/data/local-store'
import {
  buildCalibrationModel,
  caseByNo,
  chineseSeq,
  findDevice,
  periodByKey,
  readingClaimExplanation,
  siblingCasesOnSample,
  wholeCaseClaimExplanation,
  type CalCase,
  type CalPeriod,
  type CalReading,
} from '@/domain/calibration'
import {
  acceptanceForPeriod,
  claimRecheck,
  claimsForCase,
  flowState,
  registerCalibration,
  resetCalibrationFlow,
  restoreFromRoute,
  runInstrumentCheck,
  selectPeriod as storeSelectPeriod,
  submitPeriodCheck as storeSubmitPeriodCheck,
  submitRecheckConclusion,
  type Claim,
  type SupplementInput,
} from '@/domain/cal-workflow'

defineProps<{ embedded?: boolean }>()

const route = useRoute()
const externalTick = ref(0)

const model = computed(() => {
  void flowState.tick
  void externalTick.value
  return buildCalibrationModel()
})

// ---------- 查询 / 设备 ----------
const device = computed(() => {
  const byQuery = findDevice(model.value, flowState.query)
  if (byQuery) return byQuery
  return model.value.devices.find((d) => d.instrumentNo === flowState.instrumentNo)
})

function regText(d: { regNos: Set<string>; instrumentNo: string }): string {
  return [...d.regNos].join('、') || d.instrumentNo
}

function applyQuery(): void {
  const d = device.value
  flowState.instrumentNo = d?.instrumentNo ?? ''
  if (!d) flowState.periodKey = null
}

function resetQuery(): void {
  flowState.query = ''
  flowState.instrumentNo = ''
  flowState.periodKey = null
  flowState.analysisNo = null
}

function locateSibling(s: CalCase): void {
  const no = firstInstrument(s)
  flowState.query = no
  flowState.instrumentNo = no
  const d = findDevice(model.value, no)
  if (d) {
    const latest = [...d.periods].sort((a, b) => (a.calDate < b.calDate ? 1 : -1))[0]
    if (latest) storeSelectPeriod(latest)
  }
}

// ---------- 期次 / 待办 ----------
const selectedPeriod = computed<CalPeriod | undefined>(() => periodByKey(model.value, flowState.periodKey))

const periodAffectedReadings = computed<CalReading[]>(() => {
  const p = selectedPeriod.value
  if (!p) return []
  const finding = model.value.findings.find((f) => f.period.key === p.key)
  if (finding) return finding.affectedReadings
  return model.value.readings.filter((r) => r.periodKey === p.key && !r.compliant)
})

const todoCases = computed<CalCase[]>(() => {
  const nos = new Set(periodAffectedReadings.value.map((r) => r.analysisNo))
  return model.value.cases.filter((c) => nos.has(c.analysisNo))
})

/**
 * 待办面板展示的分析笔：
 * - 过期范围命中的笔（可发起读数级 / 整笔重检）
 * - 以及所选期次直接关联的全部读数笔（例如有效期内的 EQ-2 工作，可独立查看与办理）
 */
const periodLinkedReadings = computed<CalReading[]>(() => {
  const p = selectedPeriod.value
  if (!p) return []
  return model.value.readings.filter((r) => r.periodKey === p.key)
})

const displayCases = computed<CalCase[]>(() => {
  const map = new Map<string, CalCase>()
  for (const c of todoCases.value) map.set(c.analysisNo, c)
  const linkedNos = new Set(periodLinkedReadings.value.map((r) => r.analysisNo))
  for (const c of model.value.cases) {
    if (linkedNos.has(c.analysisNo) && !map.has(c.analysisNo)) map.set(c.analysisNo, c)
  }
  return [...map.values()]
})

const acceptance = computed(() => acceptanceForPeriod(flowState.periodKey ?? ''))
const acceptanceClaims = computed<Claim[]>(() =>
  acceptance.value ? flowState.claims.filter((c) => c.acceptanceId === acceptance.value!.id) : [],
)

function openPeriod(p: CalPeriod): void {
  storeSelectPeriod(p)
  flowState.analysisNo = null
  claimNumber.value = ''
  recheckModalOpen.value = false
}

function runCheck(): void {
  runInstrumentCheck(model.value.findings.map((f) => f.period.key))
}

function submitPeriodCheck(): void {
  const p = selectedPeriod.value
  if (!p) return
  storeSubmitPeriodCheck(p, todoCases.value.map((c) => c.analysisNo))
}

// ---------- 同一样品其他仪器 ----------
function siblingsOf(c: CalCase): CalCase[] {
  const no = c.readings[0]?.instrumentNo ?? flowState.instrumentNo
  return siblingCasesOnSample(model.value, c.sampleNo, no).filter((s) => s.analysisNo !== c.analysisNo)
}

function firstInstrument(c: CalCase): string {
  return c.readings[0]?.instrumentNo ?? '—'
}

function judgeSummary(c: CalCase): string {
  return c.readings.map((r) => `${r.seq === 1 ? '首次' : `第${chineseSeq(r.seq)}次`}${r.compliant ? '合规' : '过期'}`).join('/')
}

// ---------- 领取 ----------
const claimNumber = ref('')
const claimScope = ref<'first-reading' | 'whole'>('first-reading')

function claimFirstReading(c: CalCase): void {
  const p = selectedPeriod.value
  if (!p) return
  const target = [...c.readings].sort((a, b) => a.seq - b.seq)[0]
  if (!target) return
  const explanation = readingClaimExplanation([target], c.readings)
  const claim = claimRecheck({ period: p, targetCase: c, kind: 'reading', readings: [target], explanation })
  openClaimRecord(claim.id)
}

function claimWhole(c: CalCase): void {
  const p = selectedPeriod.value
  if (!p) return
  const readings = [...c.readings].sort((a, b) => a.seq - b.seq)
  const explanation = wholeCaseClaimExplanation(c)
  const claim = claimRecheck({ period: p, targetCase: c, kind: 'analysis', readings, explanation })
  openClaimRecord(claim.id)
}

function claimByNumber(): void {
  const no = claimNumber.value.trim()
  if (!no) return
  const c = caseByNo(model.value, no)
  if (!c) {
    flowState.toast = `未找到分析编号 ${no}`
    window.setTimeout(() => { if (flowState.toast === `未找到分析编号 ${no}`) flowState.toast = '' }, 2600)
    return
  }
  flowState.analysisNo = c.analysisNo
  if (claimScope.value === 'whole') {
    claimWhole(c)
  } else {
    claimFirstReading(c)
  }
}

function caseClaims(c: CalCase): Claim[] {
  return claimsForCase(c.analysisNo)
}

// ---------- 重检记录弹窗 ----------
const recheckModalOpen = ref(false)
const activeClaimId = ref<string | null>(null)
const modalCaseNo = ref<string | null>(null)
const conclusionDraft = ref('')
const reviewerDraft = ref('')

const activeClaim = computed<Claim | null>(() => flowState.claims.find((c) => c.id === activeClaimId.value) ?? null)
const activeClaimReadings = computed<CalReading[]>(() => {
  const cl = activeClaim.value
  if (!cl) return []
  return model.value.readings.filter((r) => cl.readingKeys.includes(r.key))
})
const modalClaims = computed<Claim[]>(() => {
  if (modalCaseNo.value) return claimsForCase(modalCaseNo.value)
  if (acceptance.value) return acceptanceClaims.value
  return flowState.claims
})

function openCaseRechecks(c: CalCase): void {
  modalCaseNo.value = c.analysisNo
  activeClaimId.value = null
  recheckModalOpen.value = true
}

function showAcceptanceClaims(accId: string): void {
  const list = flowState.claims.filter((c) => c.acceptanceId === accId)
  modalCaseNo.value = null
  activeClaimId.value = list[list.length - 1]?.id ?? null
  conclusionDraft.value = activeClaim.value?.conclusion ?? ''
  reviewerDraft.value = activeClaim.value?.reviewer ?? ''
  recheckModalOpen.value = true
}

function openClaimRecord(claimId: string): void {
  const cl = flowState.claims.find((c) => c.id === claimId)
  activeClaimId.value = claimId
  modalCaseNo.value = cl?.analysisNo ?? null
  conclusionDraft.value = cl?.conclusion ?? ''
  reviewerDraft.value = cl?.reviewer ?? ''
  recheckModalOpen.value = true
}

function closeRecheckModal(): void {
  recheckModalOpen.value = false
  activeClaimId.value = null
  modalCaseNo.value = null
}

function submitConclusion(): void {
  if (!activeClaim.value) return
  submitRecheckConclusion(activeClaim.value.id, conclusionDraft.value, reviewerDraft.value || '复核人')
}

// ---------- 补登记 ----------
const showSupplement = ref(false)
const supplement = ref<SupplementInput>({
  instrumentNo: '', instrumentName: '', regNo: '', periodNo: '', calDate: '', validUntil: '', basis: '',
})

function openSupplement(): void {
  const d = device.value
  const today = new Date()
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const nextYear = new Date(today)
  nextYear.setFullYear(nextYear.getFullYear() + 1)
  const isoNext = `${nextYear.getFullYear()}-${String(nextYear.getMonth() + 1).padStart(2, '0')}-${String(nextYear.getDate()).padStart(2, '0')}`
  supplement.value = {
    instrumentNo: d?.instrumentNo ?? flowState.instrumentNo ?? '',
    instrumentName: d?.instrumentName ?? '',
    regNo: d ? regText(d).split('、')[0] : '',
    periodNo: '',
    calDate: iso,
    validUntil: isoNext,
    basis: '',
  }
  showSupplement.value = true
}

function submitSupplement(): void {
  const s = supplement.value
  if (!s.instrumentNo.trim() || !s.calDate.trim() || !s.basis.trim()) return
  registerCalibration({
    instrumentNo: s.instrumentNo,
    instrumentName: s.instrumentName || s.instrumentNo,
    regNo: s.regNo || s.instrumentNo,
    periodNo: s.periodNo || `${s.instrumentNo}-CAL-${s.calDate.replace(/-/g, '')}`,
    calDate: s.calDate,
    validUntil: s.validUntil || addOneYear(s.calDate),
    basis: s.basis,
  })
  showSupplement.value = false
  // 补登记后仍停留在原期次待办：旧警示不拦截新合规检测，历史关联保持
  if (selectedPeriod.value) storeSelectPeriod(selectedPeriod.value)
}

function addOneYear(iso: string): string {
  const d = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(d.getTime())) return iso
  d.setFullYear(d.getFullYear() + 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function resetFlow(): void {
  resetCalibrationFlow()
  claimNumber.value = ''
  closeRecheckModal()
}

// ---------- 展示工具 ----------
function badgeClass(status: string): string {
  if (status === '已过期') return 'bad'
  if (status === '即将到期') return 'warn'
  return 'ok'
}

function formatTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

// ---------- 路由深链 + 数据变更同步（同标签写入 / 跨窗口） ----------
const unsubscribers: Array<() => void> = []
onMounted(() => {
  const q = route.query.q
  const period = route.query.period
  const analysis = route.query.analysis
  if (typeof q === 'string' || typeof period === 'string' || typeof analysis === 'string') {
    restoreFromRoute(
      typeof q === 'string' ? q : undefined,
      typeof period === 'string' ? period : null,
      typeof analysis === 'string' ? analysis : null,
    )
  }
  unsubscribers.push(subscribeEntryChanges(() => { externalTick.value += 1 }))
  unsubscribers.push(subscribeRowChanges(() => { externalTick.value += 1 }))
})
onUnmounted(() => {
  unsubscribers.forEach((off) => off())
})
</script>

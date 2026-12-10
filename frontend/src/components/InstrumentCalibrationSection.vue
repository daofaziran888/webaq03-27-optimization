<template>
  <section class="cal-status-section" data-testid="instrument-calibration-panel">
    <header class="cal-status-section-head">
      <h3 class="cal-anchor-title" data-testid="instrument-calibration-status">仪器检定状态</h3>
      <p class="cal-anchor-sub">
        按仪器编号精确关联实际使用日期与检定依据；EQ-1、EQ-2 即使设备名称相同，也以编号区分，互不连坐。
      </p>
    </header>

    <div v-if="model.findings.length" class="cal-status-grid">
      <article
        v-for="f in model.findings"
        :key="f.period.key"
        class="cal-status-tile"
        :class="{ 'is-expired': f.period.status === '已过期' }"
        :data-testid="`analysis-cal-finding-${f.period.instrumentNo}`"
      >
        <div class="cal-tile-line">
          <strong class="cal-tile-no">{{ f.period.instrumentNo }}</strong>
          <span class="cal-tile-name">{{ f.period.instrumentName }}</span>
          <span class="cal-badge bad">{{ f.period.status }}</span>
        </div>
        <div class="cal-tile-meta">期次 {{ f.period.periodNo }} · 检定 {{ f.period.calDate }} · 有效期至 {{ f.period.validUntil }}</div>
        <div class="cal-tile-meta">检定依据：{{ f.period.basis }}</div>
        <div class="cal-tile-count">
          精确关联 {{ f.affectedReadings.length }} 条过期读数 / {{ f.cases.length }} 笔分析（不涉及其他仪器）
        </div>
        <RouterLink
          class="btn primary cal-tile-link"
          :to="{ path: '/calibration', query: { q: f.period.regNo || f.period.instrumentNo, period: f.period.key } }"
          :data-testid="`analysis-cal-open-${f.period.instrumentNo}`"
        >
          按编号打开检定待办
        </RouterLink>
      </article>
    </div>
    <div v-else class="cal-status-ok" data-testid="instrument-calibration-all-valid">
      当前没有已过期且关联到实测读数的检定期次，各仪器分析可正常办理。
    </div>

    <p class="cal-status-hint">
      完整到期列表、期次选择、读数级 / 整笔领取重检与补登记新检定，请进入
      <RouterLink to="/calibration" class="link" data-testid="goto-calibration-desk">仪器检定复核工作台</RouterLink>。
    </p>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

import { subscribeRowChanges } from '@/data/local-store'
import { buildCalibrationModel } from '@/domain/calibration'
import { flowState } from '@/domain/cal-workflow'

// tick 变化（补登记 / 领取等写入）或同标签任意模块落盘后重新派生，保证状态实时
const dataTick = ref(0)
let unsubscribe: (() => void) | null = null
onMounted(() => {
  unsubscribe = subscribeRowChanges(() => { dataTick.value += 1 })
})
onUnmounted(() => {
  unsubscribe?.()
})

const model = computed(() => {
  void flowState.tick
  void dataTick.value
  return buildCalibrationModel()
})
</script>

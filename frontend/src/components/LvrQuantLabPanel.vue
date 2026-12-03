<template>
  <section class="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
      <div>
        <h2 class="text-base font-semibold text-white">
          Why Reactive Omni Matters: Latency Decay &amp; LVR (Loss-Versus-Rebalancing) Quant Model
        </h2>
        <p class="text-xs text-slate-400">
          Compares Reactive Omni (~1s CometBFT instant finality) against Legacy RVM (~7s block cadence) on 200ms Base Sepolia pools
        </p>
      </div>
      <span
        v-if="benchmark"
        class="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-1 font-mono text-xs text-amber-300"
      >
        {{ benchmark.summary.speedup_factor_x }}x Faster · -{{ benchmark.summary.lvr_reduction_pct }}% Toxic LVR
      </span>
    </div>

    <div class="grid grid-cols-1 md:grid-cols-3 gap-4 mb-5 text-xs">
      <label class="block rounded-lg border border-slate-800 bg-slate-950 p-3">
        <span class="text-slate-400">Pool Liquidity (USD): <strong class="text-white font-mono">${{ liquidityUsd.toLocaleString() }}</strong></span>
        <input
          v-model.number="liquidityUsd"
          type="range"
          min="500000"
          max="10000000"
          step="250000"
          class="mt-2 w-full accent-cyan-400"
          @change="emitRecalculate"
        />
      </label>

      <label class="block rounded-lg border border-slate-800 bg-slate-950 p-3">
        <span class="text-slate-400">Initial Cross-Rollup Spread: <strong class="text-white font-mono">{{ spreadBps }} bps</strong></span>
        <input
          v-model.number="spreadBps"
          type="range"
          min="25"
          max="250"
          step="5"
          class="mt-2 w-full accent-cyan-400"
          @change="emitRecalculate"
        />
      </label>

      <label class="block rounded-lg border border-slate-800 bg-slate-950 p-3">
        <span class="text-slate-400">Measured Omni Loop Latency: <strong class="text-emerald-400 font-mono">{{ omniMs }} ms</strong></span>
        <input
          v-model.number="omniMs"
          type="range"
          min="500"
          max="6000"
          step="50"
          class="mt-2 w-full accent-emerald-400"
          @change="emitRecalculate"
        />
      </label>
    </div>

    <div v-if="benchmark" class="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div
        v-for="row in benchmark.comparison"
        :key="row.architecture"
        class="rounded-lg border p-4"
        :class="
          row.reactive_block_ms === 1000
            ? 'border-emerald-500/40 bg-emerald-950/15'
            : 'border-rose-500/30 bg-rose-950/10'
        "
      >
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-semibold text-white">{{ row.architecture }}</h3>
          <span class="font-mono text-xs text-slate-300">{{ row.full_loop_latency_ms }} ms loop</span>
        </div>
        <div class="mt-3 grid grid-cols-2 gap-2.5 text-xs">
          <div class="rounded bg-slate-950/80 p-2.5">
            <div class="text-slate-400">Base 200ms Blocks Exposed</div>
            <div class="mt-0.5 font-mono text-sm font-bold text-slate-100">{{ row.base_blocks_exposed }} blocks</div>
          </div>
          <div class="rounded bg-slate-950/80 p-2.5">
            <div class="text-slate-400">Spread Capture Retention</div>
            <div class="mt-0.5 font-mono text-sm font-bold text-cyan-300">{{ row.arb_retention_pct }}%</div>
          </div>
          <div class="rounded bg-slate-950/80 p-2.5">
            <div class="text-slate-400">Expected Captured / Shock</div>
            <div class="mt-0.5 font-mono text-sm font-bold text-emerald-400">${{ row.expected_captured_usd.toFixed(2) }}</div>
          </div>
          <div class="rounded bg-slate-950/80 p-2.5">
            <div class="text-slate-400">Toxic LP LVR Bleed (1k shocks)</div>
            <div class="mt-0.5 font-mono text-sm font-bold text-rose-400">-${{ row.toxic_lvr_loss_usd.toFixed(2) }}</div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref, watch } from "vue";
import type { LvrBenchmarkResponse } from "../types";

const props = defineProps<{
  benchmark: LvrBenchmarkResponse | null;
  initialOmniMs: number;
}>();

const emit = defineEmits<{
  (e: "recalculate", params: { liquidityUsd: number; spreadBps: number; omniMs: number }): void;
}>();

const liquidityUsd = ref<number>(2800000);
const spreadBps = ref<number>(115);
const omniMs = ref<number>(props.initialOmniMs || 955);

watch(
  () => props.initialOmniMs,
  (val) => {
    if (val && val > 0) {
      omniMs.value = val;
    }
  },
  { immediate: true }
);

function emitRecalculate(): void {
  emit("recalculate", {
    liquidityUsd: liquidityUsd.value,
    spreadBps: spreadBps.value,
    omniMs: omniMs.value,
  });
}
</script>

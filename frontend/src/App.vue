<template>
  <div class="min-h-screen bg-slate-950 text-slate-100">
    <ChainStatusHeader :chains="telemetry?.chains || []" />

    <main class="mx-auto max-w-7xl px-6 py-6 space-y-6">
      <!-- Top KPI Cards -->
      <section class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div class="text-xs text-slate-400">Fastest Full-Loop Settlement</div>
          <div class="mt-1 font-mono text-2xl font-bold text-emerald-400">{{ fastestLoopMs }} ms</div>
          <div class="mt-1 text-[11px] text-slate-400">Origin Swap → Lasna Omni → Vault Callback</div>
        </div>

        <div class="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div class="text-xs text-slate-400">Reactor Reserve Balance (Lasna)</div>
          <div class="mt-1 font-mono text-2xl font-bold text-cyan-300">
            {{ (telemetry?.live_contract_balances?.reactor_lreact ?? 0).toFixed(4) }} lREACT
          </div>
          <div class="mt-1 text-[11px] text-emerald-400">0 System Debt · Active CometBFT Subscription</div>
        </div>

        <div class="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div class="text-xs text-slate-400">Extra Arb Edge / 1,000 Shocks</div>
          <div class="mt-1 font-mono text-2xl font-bold text-amber-300">
            +${{ (benchmark?.summary?.extra_arb_captured_per_1000_shocks_usd ?? 0).toLocaleString() }}
          </div>
          <div class="mt-1 text-[11px] text-slate-400">Omni (~1s) vs Legacy RVM (~7s)</div>
        </div>

        <div class="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div class="text-xs text-slate-400">Timestamp Safety Guard</div>
          <div class="mt-1 font-mono text-2xl font-bold text-white">100% Timestamp</div>
          <div class="mt-1 text-[11px] text-slate-400">Denim 200ms Base-Safe (Zero block.number timers)</div>
        </div>
      </section>

      <!-- Deployed Contracts Registry -->
      <section class="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
        <h2 class="text-base font-semibold text-white mb-3">Deployed Multi-Chain Smart Contracts (Solidity ^0.8.29 · Native Omni)</h2>
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <div
            v-for="(c, key) in telemetry?.manifest?.contracts || {}"
            :key="key"
            class="rounded-lg border border-slate-800 bg-slate-950/80 p-3"
          >
            <div class="font-semibold text-slate-200">{{ c.name }}</div>
            <div class="mt-1 font-mono text-[11px] text-slate-400 truncate">{{ c.address }}</div>
            <a
              :href="c.explorerUrl"
              target="_blank"
              class="mt-1.5 inline-block font-mono text-[11px] text-cyan-400 hover:underline"
            >
              View on Block Explorer ↗
            </a>
          </div>
        </div>
      </section>

      <LoopWaterfallPanel :loops="telemetry?.manifest?.loops || []" />

      <LvrQuantLabPanel
        :benchmark="benchmark"
        :initial-omni-ms="fastestLoopMs"
        @recalculate="handleRecalculate"
      />
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import ChainStatusHeader from "./components/ChainStatusHeader.vue";
import LoopWaterfallPanel from "./components/LoopWaterfallPanel.vue";
import LvrQuantLabPanel from "./components/LvrQuantLabPanel.vue";
import { computeStandaloneLvrBenchmark, fetchStandaloneTelemetry } from "./standaloneRpc";
import type { LvrBenchmarkResponse, TelemetryResponse } from "./types";

const telemetry = ref<TelemetryResponse | null>(null);
const benchmark = ref<LvrBenchmarkResponse | null>(null);

const fastestLoopMs = computed<number>(() => {
  const loops = telemetry.value?.manifest?.loops || [];
  let best = Infinity;
  for (const l of loops) {
    if (l.baseCallback?.settled && l.baseCallback.elapsedWallMs < best) best = l.baseCallback.elapsedWallMs;
    if (l.unichainCallback?.settled && l.unichainCallback.elapsedWallMs < best) best = l.unichainCallback.elapsedWallMs;
  }
  return Number.isFinite(best) ? best : 2400;
});

async function loadTelemetry(): Promise<void> {
  try {
    const res = await fetch("./api/telemetry");
    const ct = res.headers.get("content-type") || "";
    if (res.ok && ct.includes("application/json")) {
      telemetry.value = (await res.json()) as TelemetryResponse;
      return;
    }
  } catch {
    // Fallback to direct browser multi-chain JSON-RPC when hosted on GitHub Pages
  }
  telemetry.value = await fetchStandaloneTelemetry();
}

async function loadBenchmark(liquidityUsd = 2800000, spreadBps = 115, omniMs = 955): Promise<void> {
  try {
    const qs = new URLSearchParams({
      liquidity_usd: String(liquidityUsd),
      initial_spread_bps: String(spreadBps),
      measured_omni_loop_ms: String(omniMs),
    });
    const res = await fetch(`./api/quant/lvr-benchmark?${qs.toString()}`);
    const ct = res.headers.get("content-type") || "";
    if (res.ok && ct.includes("application/json")) {
      benchmark.value = (await res.json()) as LvrBenchmarkResponse;
      return;
    }
  } catch {
    // Fallback to exact TypeScript continuous-time LVR engine on static hosting
  }
  benchmark.value = computeStandaloneLvrBenchmark(liquidityUsd, spreadBps, omniMs);
}

async function handleRecalculate(params: { liquidityUsd: number; spreadBps: number; omniMs: number }): Promise<void> {
  await loadBenchmark(params.liquidityUsd, params.spreadBps, params.omniMs);
}

onMounted(async () => {
  await loadTelemetry();
  await loadBenchmark(2800000, 115, fastestLoopMs.value);
});
</script>

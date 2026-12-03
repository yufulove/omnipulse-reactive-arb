<template>
  <header class="border-b border-slate-800 bg-slate-900/80 backdrop-blur">
    <div class="mx-auto max-w-7xl px-6 py-4 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
      <div>
        <div class="flex items-center gap-3">
          <span class="inline-flex h-3 w-3 rounded-full bg-emerald-400 shadow-[0_0_12px_#34d399]"></span>
          <h1 class="text-xl font-bold tracking-tight text-white">
            OmniPulse <span class="text-cyan-400 font-mono text-base">v1.0</span>
          </h1>
          <span class="rounded-full border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-0.5 text-xs font-medium text-cyan-300">
            Reactive Omni · CometBFT ~1s Finality
          </span>
        </div>
        <p class="mt-1 text-xs text-slate-400">
          Sub-Second Cross-Rollup Spread Arbitrage &amp; Autonomous LP Stop-Loss Reactor (Base Sepolia 200ms ↔ Lasna Omni 1s ↔ Unichain Sepolia 1s)
        </p>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div
          v-for="chain in chains"
          :key="chain.key"
          class="rounded-lg border border-slate-800 bg-slate-950/90 px-3.5 py-2 text-xs"
        >
          <div class="flex items-center justify-between gap-3">
            <span class="font-semibold text-slate-200">{{ chain.name }}</span>
            <span class="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-emerald-400">
              {{ chain.block_cadence_ms }}ms
            </span>
          </div>
          <div class="mt-1 flex items-center justify-between font-mono text-[11px] text-slate-400">
            <span>#{{ chain.latest_block.toLocaleString() }}</span>
            <span>{{ chain.gas_price_gwei }} gwei</span>
          </div>
        </div>
      </div>
    </div>
  </header>
</template>

<script setup lang="ts">
import type { ChainHead } from "../types";

defineProps<{
  chains: ChainHead[];
}>();
</script>

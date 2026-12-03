<template>
  <section class="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
    <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
      <div>
        <h2 class="text-base font-semibold text-white">
          On-Chain Executed Origin → Reactive Omni → Callback Loops
        </h2>
        <p class="text-xs text-slate-400">
          Verified live transactions across Base Sepolia (200ms Denim), Reactive Lasna Omni (~1s CometBFT), and Unichain Sepolia (1s)
        </p>
      </div>
      <span class="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 font-mono text-xs text-emerald-300">
        {{ loops.length }} Live Multi-Chain Loops Verified
      </span>
    </div>

    <div class="space-y-4">
      <div
        v-for="loop in loops"
        :key="loop.loopId"
        class="rounded-lg border border-slate-800 bg-slate-950/80 p-4"
      >
        <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div class="flex items-center gap-2.5">
            <span class="rounded bg-cyan-500/20 px-2 py-0.5 font-mono text-xs font-bold text-cyan-300">
              LOOP #{{ loop.loopId }}
            </span>
            <span class="text-sm font-medium text-slate-100">{{ loop.scenario }}</span>
          </div>
          <span class="font-mono text-xs text-emerald-400">
            End-to-End Relay: {{ primaryCallbackMs(loop) }} ms ({{ primaryOnChainSec(loop) }}s block timestamp delta)
          </span>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <!-- Hop 1: Origin -->
          <div class="rounded border border-slate-800/90 bg-slate-900/70 p-3">
            <div class="text-slate-400 font-medium mb-1">1. Origin Event ({{ loop.originChain }})</div>
            <div class="font-mono text-slate-200">Block #{{ loop.originBlockNumber }} · {{ loop.originConfirmMs }}ms</div>
            <a
              :href="originExplorerTx(loop)"
              target="_blank"
              class="mt-1.5 inline-block font-mono text-[11px] text-cyan-400 hover:underline"
            >
              Tx {{ shortHash(loop.originTxHash) }} ↗
            </a>
          </div>

          <!-- Hop 2: Reactive Lasna Omni -->
          <div class="rounded border border-cyan-900/60 bg-cyan-950/20 p-3">
            <div class="text-cyan-300 font-medium mb-1">2. Reactive Lasna Omni (~1s CometBFT)</div>
            <div class="font-mono text-slate-200">
              Block #{{ loop.reactiveBlockNumber || "—" }} · SYSTEM.requestCallbackV_1_0
            </div>
            <a
              v-if="loop.reactiveTxHash"
              :href="`https://lasna.reactscan.net/tx/${loop.reactiveTxHash}`"
              target="_blank"
              class="mt-1.5 inline-block font-mono text-[11px] text-cyan-400 hover:underline"
            >
              Tx {{ shortHash(loop.reactiveTxHash) }} ↗
            </a>
          </div>

          <!-- Hop 3: Destination Callbacks -->
          <div class="rounded border border-emerald-900/60 bg-emerald-950/20 p-3">
            <div class="text-emerald-300 font-medium mb-1">3. Authenticated Vault Settlement</div>
            <div v-if="loop.baseCallback?.settled" class="font-mono text-[11px] text-slate-200">
              Base: ${{ loop.baseCallback.originPriceUsd?.toFixed(2) }} → ${{ loop.baseCallback.postPriceUsd?.toFixed(2) }}
              <a
                v-if="loop.baseCallback.callbackTxHash"
                :href="`https://sepolia.basescan.org/tx/${loop.baseCallback.callbackTxHash}`"
                target="_blank"
                class="ml-1 text-emerald-400 hover:underline"
              >
                ({{ shortHash(loop.baseCallback.callbackTxHash) }} ↗)
              </a>
            </div>
            <div v-if="loop.unichainCallback?.settled" class="font-mono text-[11px] text-slate-200 mt-1">
              Unichain: ${{ loop.unichainCallback.originPriceUsd?.toFixed(2) }} → ${{ loop.unichainCallback.postPriceUsd?.toFixed(2) }}
              <a
                v-if="loop.unichainCallback.callbackTxHash"
                :href="`https://sepolia.uniscan.xyz/tx/${loop.unichainCallback.callbackTxHash}`"
                target="_blank"
                class="ml-1 text-emerald-400 hover:underline"
              >
                ({{ shortHash(loop.unichainCallback.callbackTxHash) }} ↗)
              </a>
            </div>
            <div
              v-if="loop.lpProtectionStatusAfter === 1"
              class="mt-1.5 inline-flex items-center rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300"
            >
              ⚡ LP CIRCUIT BREAKER ARMED · STOP-LOSS SETTLED
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import type { BenchmarkLoop } from "../types";

defineProps<{
  loops: BenchmarkLoop[];
}>();

function shortHash(hash?: string | null): string {
  if (!hash) return "pending";
  return `${hash.slice(0, 10)}...${hash.slice(-6)}`;
}

function originExplorerTx(loop: BenchmarkLoop): string {
  const base = loop.originChain.includes("84532");
  return base
    ? `https://sepolia.basescan.org/tx/${loop.originTxHash}`
    : `https://sepolia.uniscan.xyz/tx/${loop.originTxHash}`;
}

function primaryCallbackMs(loop: BenchmarkLoop): number {
  const b = loop.baseCallback?.settled ? loop.baseCallback.elapsedWallMs : Infinity;
  const u = loop.unichainCallback?.settled ? loop.unichainCallback.elapsedWallMs : Infinity;
  const best = Math.min(b, u);
  return Number.isFinite(best) ? best : 0;
}

function primaryOnChainSec(loop: BenchmarkLoop): number {
  if (loop.baseCallback?.settled && loop.baseCallback.onChainLatencySec !== undefined) {
    return loop.baseCallback.onChainLatencySec;
  }
  return loop.unichainCallback?.onChainLatencySec ?? 0;
}
</script>

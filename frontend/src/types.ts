export interface ChainHead {
  key: string;
  name: string;
  chain_id: number;
  block_cadence_ms: number;
  explorer: string;
  latest_block: number;
  gas_price_gwei: number;
  online: boolean;
}

export interface ContractEntry {
  name: string;
  chainId: number;
  address: string;
  deployTxHash: string;
  subscribeTxHash?: string;
  explorerUrl: string;
}

export interface CallbackResult {
  settled: boolean;
  elapsedWallMs: number;
  callbackTxHash?: string | null;
  callbackBlockNumber?: number | null;
  onChainLatencySec?: number;
  spreadBps?: number;
  actionType?: number;
  originPriceUsd?: number;
  postPriceUsd?: number;
}

export interface BenchmarkLoop {
  loopId: number;
  scenario: string;
  originChain: string;
  originTxHash: string;
  originBlockNumber: number;
  originConfirmMs: number;
  reactiveTxHash?: string | null;
  reactiveBlockNumber?: number | null;
  baseCallback?: CallbackResult;
  unichainCallback?: CallbackResult;
  lpProtectionStatusAfter?: number;
}

export interface TelemetryResponse {
  chains: ChainHead[];
  manifest: {
    deployed: boolean;
    generatedAtUtc?: string;
    deployer?: string;
    contracts: Record<string, ContractEntry>;
    loops: BenchmarkLoop[];
  };
  live_contract_balances: Record<string, number>;
}

export interface LvrBenchmarkResponse {
  inputs: {
    liquidity_usd: number;
    annual_volatility: number;
    initial_spread_bps: number;
    notional_trade_usd: number;
    measured_omni_loop_ms: number;
    legacy_rvm_loop_ms: number;
  };
  summary: {
    speedup_factor_x: number;
    omni_retention_pct: number;
    legacy_retention_pct: number;
    lvr_reduction_pct: number;
    extra_arb_captured_per_1000_shocks_usd: number;
  };
  comparison: Array<{
    architecture: string;
    reactive_block_ms: number;
    full_loop_latency_ms: number;
    base_blocks_exposed: number;
    unichain_blocks_exposed: number;
    arb_retention_pct: number;
    expected_captured_usd: number;
    toxic_lvr_loss_usd: number;
  }>;
  decay_curve: Array<{
    latency_ms: number;
    retention_pct: number;
    captured_usd: number;
    base_blocks_elapsed: number;
  }>;
}

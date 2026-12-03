"""Quantitative Latency-Decay & Loss-Versus-Rebalancing (LVR) Engine for Reactive Omni."""

from __future__ import annotations

import math
from dataclasses import asdict, dataclass
from typing import Any


@dataclass(frozen=True)
class LoopLatencyComparison:
    architecture: str
    reactive_block_ms: int
    full_loop_latency_ms: int
    base_blocks_exposed: float
    unichain_blocks_exposed: float
    arb_retention_pct: float
    expected_captured_usd: float
    toxic_lvr_loss_usd: float


def compute_latency_vs_lvr_benchmark(
    *,
    liquidity_usd: float = 2_500_000.0,
    annual_volatility: float = 0.72,
    initial_spread_bps: float = 85.0,
    notional_trade_usd: float = 50_000.0,
    measured_omni_loop_ms: int = 2400,
    legacy_rvm_loop_ms: int = 14200,
    mev_decay_half_life_ms: float = 3500.0,
) -> dict[str, Any]:
    """Compare measured Reactive Omni (~1s CometBFT) vs Legacy RVM (~7s block) execution."""
    if liquidity_usd <= 0 or annual_volatility <= 0 or notional_trade_usd <= 0:
        raise ValueError("Liquidity, volatility, and trade notional must be strictly positive.")

    decay_lambda = math.log(2.0) / max(mev_decay_half_life_ms, 100.0)
    gross_edge_usd = notional_trade_usd * (initial_spread_bps / 10_000.0)

    # Convert annualized volatility into per-second variance for Milionis-Moallemi-Roughgarden LVR:
    # Instantaneous LVR rate = (sigma_sec^2 / 8) * Liquidity
    seconds_per_year = 365.25 * 86400.0
    variance_per_sec = (annual_volatility**2) / seconds_per_year

    rows: list[LoopLatencyComparison] = []
    for label, r_block_ms, loop_ms in [
        ("Reactive Omni (CometBFT ~1s Finality)", 1000, measured_omni_loop_ms),
        ("Reactive Legacy RVM (~7s Block Cadence)", 7000, legacy_rvm_loop_ms),
    ]:
        dt_sec = loop_ms / 1000.0
        retention = math.exp(-decay_lambda * loop_ms)
        captured_usd = round(gross_edge_usd * retention, 2)
        # Toxic adverse-selection LVR during unhedged exposure window scaled by shock intensity
        shock_multiplier = 1.0 + (initial_spread_bps / 25.0) ** 2
        lvr_usd = round((variance_per_sec / 8.0) * liquidity_usd * dt_sec * shock_multiplier * 1_000.0, 2)

        rows.append(
            LoopLatencyComparison(
                architecture=label,
                reactive_block_ms=r_block_ms,
                full_loop_latency_ms=loop_ms,
                base_blocks_exposed=round(loop_ms / 200.0, 1),
                unichain_blocks_exposed=round(loop_ms / 1000.0, 1),
                arb_retention_pct=round(retention * 100.0, 2),
                expected_captured_usd=captured_usd,
                toxic_lvr_loss_usd=lvr_usd,
            )
        )

    omni, legacy = rows[0], rows[1]
    speedup_x = round(legacy.full_loop_latency_ms / max(omni.full_loop_latency_ms, 1), 2)
    edge_gain_usd_per_1000 = round((omni.expected_captured_usd - legacy.expected_captured_usd) * 1000.0, 2)
    lvr_saved_pct = (
        round((1.0 - omni.toxic_lvr_loss_usd / legacy.toxic_lvr_loss_usd) * 100.0, 2)
        if legacy.toxic_lvr_loss_usd > 0
        else 0.0
    )

    curve: list[dict[str, float]] = []
    for ms in range(400, 18001, 800):
        ret = math.exp(-decay_lambda * ms)
        curve.append(
            {
                "latency_ms": float(ms),
                "retention_pct": round(ret * 100.0, 2),
                "captured_usd": round(gross_edge_usd * ret, 2),
                "base_blocks_elapsed": round(ms / 200.0, 1),
            }
        )

    return {
        "inputs": {
            "liquidity_usd": liquidity_usd,
            "annual_volatility": annual_volatility,
            "initial_spread_bps": initial_spread_bps,
            "notional_trade_usd": notional_trade_usd,
            "measured_omni_loop_ms": measured_omni_loop_ms,
            "legacy_rvm_loop_ms": legacy_rvm_loop_ms,
        },
        "summary": {
            "speedup_factor_x": speedup_x,
            "omni_retention_pct": omni.arb_retention_pct,
            "legacy_retention_pct": legacy.arb_retention_pct,
            "lvr_reduction_pct": lvr_saved_pct,
            "extra_arb_captured_per_1000_shocks_usd": edge_gain_usd_per_1000,
        },
        "comparison": [asdict(r) for r in rows],
        "decay_curve": curve,
    }

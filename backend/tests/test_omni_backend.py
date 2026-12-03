"""Comprehensive Pytest Unit Test Suite for OmniPulse Quant & Telemetry Engine (Zero Live Network Calls)."""

from __future__ import annotations

import json
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from backend.app.lvr_quant_engine import compute_latency_vs_lvr_benchmark
from backend.app.main import app
from backend.app.omni_inspector import OmniTelemetryInspector


def test_lvr_benchmark_should_show_higher_retention_and_lower_lvr_for_reactive_omni() -> None:
    res = compute_latency_vs_lvr_benchmark(
        liquidity_usd=2_800_000.0,
        annual_volatility=0.75,
        initial_spread_bps=115.0,
        notional_trade_usd=50_000.0,
        measured_omni_loop_ms=2_200,
        legacy_rvm_loop_ms=14_200,
    )
    summary = res["summary"]
    assert summary["speedup_factor_x"] > 5.0
    assert summary["omni_retention_pct"] > summary["legacy_retention_pct"]
    assert summary["lvr_reduction_pct"] > 75.0
    assert summary["extra_arb_captured_per_1000_shocks_usd"] > 0
    assert len(res["decay_curve"]) > 10


def test_lvr_benchmark_should_reject_non_positive_inputs() -> None:
    with pytest.raises(ValueError, match="strictly positive"):
        compute_latency_vs_lvr_benchmark(liquidity_usd=0.0)


@pytest.mark.asyncio
async def test_omni_inspector_should_parse_mocked_multi_chain_rpc_and_manifest(tmp_path: Path) -> None:
    manifest_file = tmp_path / "testnet-manifest.json"
    manifest_file.write_text(
        json.dumps(
            {
                "deployed": True,
                "contracts": {
                    "reactor": {"address": "0x" + "1" * 40},
                    "baseVault": {"address": "0x" + "2" * 40},
                    "unichainVault": {"address": "0x" + "3" * 40},
                },
                "loops": [{"loopId": 1, "originTxHash": "0xabc"}],
            }
        ),
        encoding="utf-8",
    )

    def mock_rpc(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        method = body["method"]
        if method == "eth_blockNumber":
            return httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": "0x1000"})
        if method == "eth_gasPrice":
            return httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": "0x3b9aca00"})  # 1 gwei
        if method == "eth_getBalance":
            return httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": "0xde0b6b3a7640000"})  # 1.0
        return httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": "0x0"})

    inspector = OmniTelemetryInspector(
        manifest_file,
        client=httpx.AsyncClient(transport=httpx.MockTransport(mock_rpc)),
    )
    snap = await inspector.build_live_snapshot()
    assert len(snap["chains"]) == 3
    assert all(c["online"] is True and c["latest_block"] == 4096 for c in snap["chains"])
    assert snap["live_contract_balances"]["reactor_lreact"] == 1.0
    assert snap["manifest"]["deployed"] is True


def test_fastapi_quant_endpoint_returns_valid_schema() -> None:
    with TestClient(app) as client:
        r_health = client.get("/api/health")
        assert r_health.status_code == 200
        assert r_health.json()["status"] == "ok"

        r_bench = client.get("/api/quant/lvr-benchmark?measured_omni_loop_ms=2100&initial_spread_bps=120")
        assert r_bench.status_code == 200
        data = r_bench.json()
        assert data["inputs"]["measured_omni_loop_ms"] == 2100
        assert data["summary"]["omni_retention_pct"] > 50.0

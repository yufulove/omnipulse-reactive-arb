"""FastAPI Server for OmniPulse Sub-Second Cross-Rollup Reactive Omni Terminal."""

from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator

from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from backend.app.lvr_quant_engine import compute_latency_vs_lvr_benchmark
from backend.app.omni_inspector import OmniTelemetryInspector

ROOT_DIR = Path(__file__).resolve().parents[2]
MANIFEST_PATH = ROOT_DIR / "deployments" / "testnet-manifest.json"
DIST_DIR = ROOT_DIR / "frontend" / "dist"


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    app.state.inspector = OmniTelemetryInspector(MANIFEST_PATH)
    try:
        yield
    finally:
        await app.state.inspector.close()


app = FastAPI(
    title="OmniPulse — Reactive Omni Cross-Rollup Latency & LVR Terminal",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "engine": "OmniPulse Reactive Omni v1.0"}


@app.get("/api/telemetry")
async def get_live_telemetry() -> dict:
    inspector: OmniTelemetryInspector = app.state.inspector
    return await inspector.build_live_snapshot()


@app.get("/api/quant/lvr-benchmark")
async def get_lvr_benchmark(
    liquidity_usd: float = Query(2_500_000.0, gt=1_000.0, le=500_000_000.0),
    annual_volatility: float = Query(0.72, gt=0.05, le=3.50),
    initial_spread_bps: float = Query(115.0, gt=5.0, le=1_000.0),
    notional_trade_usd: float = Query(50_000.0, gt=100.0, le=10_000_000.0),
    measured_omni_loop_ms: int = Query(2_350, ge=300, le=30_000),
    legacy_rvm_loop_ms: int = Query(14_200, ge=1_000, le=60_000),
) -> dict:
    return compute_latency_vs_lvr_benchmark(
        liquidity_usd=liquidity_usd,
        annual_volatility=annual_volatility,
        initial_spread_bps=initial_spread_bps,
        notional_trade_usd=notional_trade_usd,
        measured_omni_loop_ms=measured_omni_loop_ms,
        legacy_rvm_loop_ms=legacy_rvm_loop_ms,
    )


if DIST_DIR.exists():
    assets_dir = DIST_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str) -> FileResponse:
        candidate = DIST_DIR / full_path
        if full_path and candidate.exists() and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(DIST_DIR / "index.html"))

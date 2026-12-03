"""Live Multi-Chain EVM JSON-RPC Telemetry Inspector for Base Sepolia, Unichain Sepolia & Lasna Omni."""

from __future__ import annotations

import asyncio
import json
import logging
from pathlib import Path
from typing import Any

import httpx

logger = logging.getLogger("omnipulse.inspector")

CHAIN_CONFIGS: dict[str, dict[str, Any]] = {
    "base_sepolia": {
        "name": "Base Sepolia",
        "chain_id": 84532,
        "block_cadence_ms": 200,
        "rpc_url": "https://sepolia.base.org",
        "explorer": "https://sepolia.basescan.org",
        "callback_proxy": "0x476F44b11F5C942c58f4c8E3d0300E5710743585",
    },
    "reactive_lasna": {
        "name": "Reactive Lasna Omni",
        "chain_id": 5318007,
        "block_cadence_ms": 1000,
        "rpc_url": "https://lasna-rpc.rnk.dev/",
        "explorer": "https://lasna.reactscan.net",
        "system_contract": "0x8888888888888888888888888888888888888888",
    },
    "unichain_sepolia": {
        "name": "Unichain Sepolia",
        "chain_id": 1301,
        "block_cadence_ms": 1000,
        "rpc_url": "https://sepolia.unichain.org",
        "explorer": "https://sepolia.uniscan.xyz",
        "callback_proxy": "0x775c9B990ADe401060B78D0e98684eEf8d2466C1",
    },
}

# Function selectors (4-byte keccak256)
SEL_SPOT_PRICE = "0x36cf7c82"  # spotPriceE8()
SEL_LIQUIDITY = "0x9d168d9b"   # liquidityUsdE6()
SEL_SEQ_ID = "0x802b8e21"      # sequenceId()
SEL_LP_STATUS = "0x69b06f25"   # lpProtectionStatus()
SEL_DEBT = "0x52b5105d"        # debt(address)


def _decode_uint(hex_val: str | None) -> int:
    if not hex_val or hex_val == "0x":
        return 0
    return int(hex_val, 16)


class OmniTelemetryInspector:
    """Reads live block heights, contract balances, pool prices, and benchmark receipts."""

    def __init__(self, manifest_path: Path, client: httpx.AsyncClient | None = None) -> None:
        self.manifest_path = manifest_path
        self._external_client = client is not None
        self._client = client or httpx.AsyncClient(timeout=8.0)

    async def close(self) -> None:
        if not self._external_client:
            await self._client.aclose()

    def load_manifest(self) -> dict[str, Any]:
        if not self.manifest_path.exists():
            return {"deployed": False, "contracts": {}, "loops": []}
        return json.loads(self.manifest_path.read_text(encoding="utf-8"))

    async def _rpc_call(self, rpc_url: str, method: str, params: list[Any]) -> Any:
        resp = await self._client.post(
            rpc_url,
            json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params},
        )
        resp.raise_for_status()
        payload = resp.json()
        if "error" in payload:
            raise RuntimeError(f"RPC error on {rpc_url} ({method}): {payload['error']}")
        return payload.get("result")

    async def fetch_chain_head(self, key: str) -> dict[str, Any]:
        cfg = CHAIN_CONFIGS[key]
        try:
            blk_hex, gp_hex = await asyncio.gather(
                self._rpc_call(cfg["rpc_url"], "eth_blockNumber", []),
                self._rpc_call(cfg["rpc_url"], "eth_gasPrice", []),
            )
            return {
                "key": key,
                "name": cfg["name"],
                "chain_id": cfg["chain_id"],
                "block_cadence_ms": cfg["block_cadence_ms"],
                "explorer": cfg["explorer"],
                "latest_block": _decode_uint(blk_hex),
                "gas_price_gwei": round(_decode_uint(gp_hex) / 1e9, 4),
                "online": True,
            }
        except Exception as exc:
            logger.warning("Chain head probe failed for %s: %s", key, exc)
            return {
                "key": key,
                "name": cfg["name"],
                "chain_id": cfg["chain_id"],
                "block_cadence_ms": cfg["block_cadence_ms"],
                "explorer": cfg["explorer"],
                "latest_block": 0,
                "gas_price_gwei": 0.0,
                "online": False,
            }

    async def build_live_snapshot(self) -> dict[str, Any]:
        manifest = self.load_manifest()
        heads = await asyncio.gather(
            self.fetch_chain_head("base_sepolia"),
            self.fetch_chain_head("reactive_lasna"),
            self.fetch_chain_head("unichain_sepolia"),
        )

        contracts = manifest.get("contracts") or {}
        live_balances: dict[str, float] = {}
        for label, rpc_key, addr_key in [
            ("reactor_lreact", "reactive_lasna", "reactor"),
            ("base_vault_eth", "base_sepolia", "baseVault"),
            ("unichain_vault_eth", "unichain_sepolia", "unichainVault"),
        ]:
            addr = (contracts.get(addr_key) or {}).get("address")
            if addr:
                try:
                    bal_hex = await self._rpc_call(
                        CHAIN_CONFIGS[rpc_key]["rpc_url"],
                        "eth_getBalance",
                        [addr, "latest"],
                    )
                    live_balances[label] = round(_decode_uint(bal_hex) / 1e18, 6)
                except Exception as exc:
                    logger.warning("Balance lookup failed for %s (%s): %s", label, addr, exc)
                    live_balances[label] = 0.0

        return {
            "chains": list(heads),
            "manifest": manifest,
            "live_contract_balances": live_balances,
        }

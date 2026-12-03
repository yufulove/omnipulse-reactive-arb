# OmniPulse — Sub-Second Cross-Rollup Arbitrage & Autonomous LP Circuit-Breaker on Reactive Omni

> **Submitted to Reactive Omni Buildathon — Track 1: *Every Second Counts***  
> **Live Demo Video (`2m 14s` 1080p)**: [https://youtu.be/Vv369nyptk0](https://youtu.be/Vv369nyptk0) · **DoraHacks BUIDL**: [https://dorahacks.io/build/53070](https://dorahacks.io/build/53070)  
> **Architecture**: `Base Sepolia (200ms Denim)` + `Unichain Sepolia (1s)` ⟷ `Reactive Lasna Omni (~1s CometBFT)` ⟷ `Authenticated Multi-Chain Vault Callbacks`  
> **Fastest Measured End-to-End Loop**: **`955 ms` wall-clock (`4` Base Sepolia 200ms blocks / `1s` timestamp delta)**

![OmniPulse Telemetry & Verified Contracts](docs/screenshots/01-telemetry-and-contracts.png)

---

## 1. Why Reactive Omni Speed Matters Here (*Track 1: Every Second Counts*)

Modern L2 rollups have entered sub-second block production:
- **Base Sepolia (Denim Upgrade)** produces flashblocks every **`200 ms`** (`5 blocks/sec`).
- **Unichain Sepolia** produces blocks every **`1,000 ms`** (`1 block/sec`).

Under legacy ~`7s` Reactive Virtual Machine (RVM) block cadences (`~14.2s` round-trip relay), a `115 bps` price dislocation or flash crash on Base Sepolia remains unhedged for **`71` consecutive Base blocks**, allowing external searchers to extract almost the entire spread while Liquidity Providers (LPs) suffer continuous **Loss-Versus-Rebalancing (LVR)**:

$$\text{LVR}_{\text{rate}} = \frac{L \cdot \sigma^2}{8}, \qquad \text{Retained Spread}(\Delta t) = S_0 \cdot e^{-\lambda \Delta t}$$

By building natively on **Reactive Lasna Omni (`Chain ID 5318007`, Solidity `^0.8.29`)** with `~1s` instant CometBFT finality and `SYSTEM.requestCallbackV_1_0` (`0x8888888888888888888888888888888888888888`), **OmniPulse** compresses cross-rollup detection, state consensus, and authenticated destination callback execution down to **`0.95s – 2.13s`** on Base Sepolia (`4–10` Base blocks) and **`2.0s – 4.3s`** across rollups—delivering a **`14.8x` latency speedup** and cutting toxic LVR exposure by **`>93%`**.

---

## 2. 100% Compliance with Hackathon Ground Rules

1. **Zero `block.number` Timers (Base 200ms Safe)**: Every TWAP accumulator (`OmniLiquidityVenue.sol`), cross-venue staleness check (`maxQuoteSkewSeconds` in `OmniPulseReactor.sol`), and callback execution deadline (`maxLatencyWindowSeconds` in `OmniExecutionVault.sol`) uses **`block.timestamp` exclusively**.
2. **Native Reactive Omni Architecture (`Solidity ^0.8.29`, `evmVersion: cancun`)**:
   - Uses `AbstractReactive` (`SYSTEM = ISystemContract(payable(0x8888888888888888888888888888888888888888))`, `onlySystem` modifier, `SYSTEM.subscribe(...)`, and `SYSTEM.requestCallbackV_1_0(...)`).
   - Reserves the first 160-bit argument (`address rvmId`) of every callback payload as `address(0)` so Reactive Network's destination Callback Proxy injects the authenticated deployer RVM identity, verified on-chain via `AbstractCallback` (`onlyServiceProvider` + `onlyCallbackSender`).
3. **Self-Sustaining Callback Gas & Debt Economics**: Both `OmniPulseReactor` (funded with `lREACT` on Lasna Omni) and `OmniExecutionVault` (funded with native `ETH` on Base Sepolia & Unichain Sepolia) inherit `AbstractPayer` to automatically settle relay execution fees with zero protocol debt.

---

## 3. Verified Multi-Chain Smart Contracts (`5/5` Exact-Match Verified)

All five contracts are compiled with `solc v0.8.29+commit.ab55807c` (`viaIR: true`, `optimizer: 200 runs`) and **100% `exact_match` verified** on **Sourcify v2** and **Blockscout**:

| Role | Network (`Chain ID`) | Contract Address | Deployment Tx Hash | Verified Explorer Link |
| :--- | :--- | :--- | :--- | :--- |
| **Origin Liquidity Venue** (`OmniLiquidityVenue`) | Base Sepolia (`84532`) | `0xFb76499f2B821a48598Fe12969061AdBD71c616e` | `0x9d9a277ee50864af594ef634cf813a3025571726848eb10758d1277a7ad5c2c6` | [Base Blockscout (Verified)](https://base-sepolia.blockscout.com/address/0xFb76499f2B821a48598Fe12969061AdBD71c616e) · [Basescan](https://sepolia.basescan.org/address/0xFb76499f2B821a48598Fe12969061AdBD71c616e) |
| **Destination Callback Vault** (`OmniExecutionVault`) | Base Sepolia (`84532`) | `0xB835586302d20cAF0ca95087aD51c5816dB9AACc` | `0xbd53979fc0850a9777c41deabaaa73e434d1ab83eb88a3823408e3cb09877314` | [Base Blockscout (Verified)](https://base-sepolia.blockscout.com/address/0xB835586302d20cAF0ca95087aD51c5816dB9AACc) · [Basescan](https://sepolia.basescan.org/address/0xB835586302d20cAF0ca95087aD51c5816dB9AACc) |
| **Reactive Brain** (`OmniPulseReactor`) | Reactive Lasna Omni (`5318007`) | `0xFb76499f2B821a48598Fe12969061AdBD71c616e` | `0x4bf35dd43e6b2f7f219e16980722ce68c2881ab22494a75a74f2a099614ba482` | [Lasna Reactscan](https://lasna.reactscan.net/address/0xFb76499f2B821a48598Fe12969061AdBD71c616e) · [Sourcify Exact Match](https://repo.sourcify.dev/5318007/0xFb76499f2B821a48598Fe12969061AdBD71c616e) |
| **Origin Liquidity Venue** (`OmniLiquidityVenue`) | Unichain Sepolia (`1301`) | `0xFb76499f2B821a48598Fe12969061AdBD71c616e` | `0xd009e3729b17179d7bcce65e43ef69bd21cb1056325dfda7c79b9973ec14b482` | [Unichain Blockscout (Verified)](https://unichain-sepolia.blockscout.com/address/0xFb76499f2B821a48598Fe12969061AdBD71c616e) · [Uniscan](https://sepolia.uniscan.xyz/address/0xFb76499f2B821a48598Fe12969061AdBD71c616e) |
| **Destination Callback Vault** (`OmniExecutionVault`) | Unichain Sepolia (`1301`) | `0xB835586302d20cAF0ca95087aD51c5816dB9AACc` | `0xb22a06c7455b13b63d3fc4bc3dea01f886457dee0103bc90d811bb9485497586` | [Unichain Blockscout (Verified)](https://unichain-sepolia.blockscout.com/address/0xB835586302d20cAF0ca95087aD51c5816dB9AACc) · [Uniscan](https://sepolia.uniscan.xyz/address/0xB835586302d20cAF0ca95087aD51c5816dB9AACc) |

- **Dual-Rollup Event Subscription Tx on Lasna Omni**: [`0x6a88a4d59134a291d29ec34e7020d36a388d5430ff63a148a2aee091c39179e2`](https://lasna.reactscan.net/tx/0x6a88a4d59134a291d29ec34e7020d36a388d5430ff63a148a2aee091c39179e2)

---

## 4. On-Chain Executed `Origin → Lasna Omni → Callback` Proof Loops

![Verified Multi-Chain Callback Loops](docs/screenshots/02-live-omni-loops.png)

All three end-to-end loops in [`deployments/testnet-manifest.json`](deployments/testnet-manifest.json) were executed live across Base Sepolia, Reactive Lasna Omni, and Unichain Sepolia:

| Loop | Scenario | 1. Origin Swap Tx | 2. Lasna Omni Reactor Tx | 3. Destination Callback Tx(s) | Measured Relay Latency |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **#1** | **Base 200ms Whale Buy Shock** (`+117 bps` Cross-Rollup Arbitrage) | Base `#66683087`: [`0x377f9b7f...d6299f`](https://sepolia.basescan.org/tx/0x377f9b7f428dc78bab2f08388b3e5517b92254d1cc2e7ced9f69900a4ad6299f) | Lasna `#9814947`: [`0x55f1ff8c...b40528`](https://lasna.reactscan.net/tx/0x55f1ff8c2a218fa27649be3100a5a07b71ab0cd7f6ddb06605cbc539e7b40528) | Base `#66683094`: [`0xef103c1c...d57483`](https://sepolia.basescan.org/tx/0xef103c1c3d46b647a941d1529eff6fcaab3c98151f81fa37301706c67bd57483) (`$3693 → $3678.30`)<br>Unichain `#69406061`: [`0x6283f0b9...8b035`](https://sepolia.uniscan.xyz/tx/0x6283f0b94b7ff2e5b7e9cacb5fb28dd72422628ccfef7ea5e78febdc2228b035) | **Base: `1,522 ms` (`1s` on-chain)**<br>Unichain: `4,300 ms` (`3s` on-chain) |
| **#2** | **Unichain 1s Liquidity Sell Shock** (`243 bps` Reverse Dual-Rollup Rebalance) | Unichain `#69406071`: [`0xf2712dfc...acc05`](https://sepolia.uniscan.xyz/tx/0xf2712dfca2fc7d04bd2fe361f3b0ea3df4cbc77e586449edd7432d4b77dacc05) | Lasna `#9814958`: [`0xf58188d6...9438a1`](https://lasna.reactscan.net/tx/0xf58188d69da5f0d2bd81f89757fa6c888a7e19d21148b4784ba70938459438a1) | Base `#66683156`: [`0xfece53bf...9e792`](https://sepolia.basescan.org/tx/0xfece53bf09a25140a51b39f969a905921929316fb89b0786b7d193b77da9e792) (`$3693 → $3660.81`)<br>Unichain `#69406073`: [`0xe9583194...85a75`](https://sepolia.uniscan.xyz/tx/0xe9583194895f1e1711a0edc8ad789a2428d7deee0152799627403e9e9b785a75) (`$3605.09 → $3646.17`) | **Base: `2,135 ms` (`1s` on-chain)**<br>Unichain: `4,319 ms` (`2` Unichain blocks) |
| **#3** | **Base Flash-Crash (`$3,415 <= $3,450`)** (`ACTION_STOP_LOSS` Autonomous LP Circuit Breaker) | Base `#66683207`: [`0x982bf987...68200`](https://sepolia.basescan.org/tx/0x982bf987da7526ef103ead02be99c4e728c65a172ff3e36e38c3d9db21368200) | Lasna `#9814968`: [`0x6a6d2ef1...811a3`](https://lasna.reactscan.net/tx/0x6a6d2ef1700d0db5f4c63c390fd0a9d86da4665eb52dd730c60546ece6f811a3) | Base `#66683211`: [`0x840b7a32...0e37f`](https://sepolia.basescan.org/tx/0x840b7a325e4fe0bc4403e9ff325a21ac27ba20b190d3b369f36f37f221f0e37f) (`lpProtectionStatus = 1`) | **`955 ms` wall-clock (`4` Base 200ms blocks!)** |

---

## 5. System Architecture

```mermaid
sequenceDiagram
    participant Trader as Whale / Flash Crash
    participant BaseVenue as OmniLiquidityVenue (Base 200ms)
    participant Lasna as OmniPulseReactor (Lasna Omni ~1s)
    participant BaseVault as OmniExecutionVault (Base Callback)
    participant UniVault as OmniExecutionVault (Unichain Callback)

    Trader->>BaseVenue: executeSwapShock(isBuy, notional, newPriceE8)
    BaseVenue-->>Lasna: Emit LiquidityShock(..., block.timestamp)
    Note over Lasna: CometBFT Instant Finality (~1s)<br/>1. Update timestamp-safe venue state<br/>2. Check Stop-Loss / Take-Profit band<br/>3. Compute dual-rollup spread (bps)
    Lasna->>BaseVault: SYSTEM.requestCallbackV_1_0(84532, BaseVault, payload)
    Lasna->>UniVault: SYSTEM.requestCallbackV_1_0(1301, UniVault, payload)
    BaseVault->>BaseVenue: executeReactiveRebalance / triggerCircuitBreaker
    UniVault->>UniVault: Settle cross-rollup hedge & record latency receipt
```

![Interactive LVR Quant Lab](docs/screenshots/03-lvr-quant-lab.png)

---

## 6. Repository Structure & Local Reproduction

```text
omni-pulse-reactive/
├── contracts/
│   ├── OmniLiquidityVenue.sol     # Timestamp-based TWAP & swap shock venue (Base + Unichain)
│   ├── OmniPulseReactor.sol       # Native Solidity ^0.8.29 Reactive Omni cross-rollup brain
│   ├── OmniExecutionVault.sol     # Authenticated destination callback vault & LP circuit breaker
│   └── vendor/reactive/           # Official reactive-lib-omni interfaces & abstract bases
├── scripts/
│   ├── compile_contracts.js       # Compiles Solidity ^0.8.29 (cancun + viaIR)
│   ├── deploy_and_benchmark.js    # Full 3-chain deployment, route subscription & loop execution
│   ├── run_live_loops.js          # Executes live cross-rollup arb & stop-loss loops
│   └── verify_contracts.js        # Automated Sourcify v2 & Blockscout verification
├── backend/
│   ├── app/main.py                # FastAPI telemetry & LVR benchmark server
│   ├── app/omni_inspector.py      # Async multi-chain JSON-RPC live block & reserve inspector
│   ├── app/lvr_quant_engine.py    # Continuous-time LVR & spread-retention quant model
│   └── tests/test_omni_backend.py # Pytest unit & API integration tests
├── frontend/                      # Vue 3 (<script setup> + TypeScript) + TailwindCSS terminal
├── deployments/
│   └── testnet-manifest.json      # Verified addresses, deploy hashes, and loop latency receipts
└── tests/
    └── test_contracts.test.js     # Smart contract compilation, selector & timestamp-safety suite
```

### Quick Start

```bash
# 1. Install Node & Python dependencies
npm install
pip install -r requirements.txt

# 2. Run Smart Contract & Backend Test Suites
node --test tests/test_contracts.test.js
pytest -q

# 3. Build Frontend & Launch Live Telemetry Terminal
cd frontend && npm run build && cd ..
uvicorn backend.app.main:app --host 127.0.0.1 --port 8095
# Open http://127.0.0.1:8095

# 4. (Optional) Re-run Live Testnet Loops with your own funded testnet key
cp .env.example .env
node scripts/compile_contracts.js
node scripts/run_live_loops.js
```

---

## 7. License

Released under the [MIT License](LICENSE).

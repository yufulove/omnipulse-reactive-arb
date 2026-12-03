const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForVaultExecution(vault, prevCount, provider, vaultAddr, vaultAbi, timeoutMs = 45000) {
  const tStart = Date.now();
  const iface = new ethers.Interface(vaultAbi);
  const settledTopic = iface.getEvent("OmniCallbackSettled").topicHash;

  while (Date.now() - tStart < timeoutMs) {
    const count = Number(await vault.totalExecutions());
    if (count > prevCount) {
      const elapsedWallMs = Date.now() - tStart;
      const latestRec = await vault.getReceipt(count - 1);
      const curBlock = await provider.getBlockNumber();
      // Base Sepolia RPC caps eth_getLogs to max 200 blocks
      const logs = await provider.getLogs({
        address: vaultAddr,
        topics: [settledTopic],
        fromBlock: Math.max(0, curBlock - 180),
        toBlock: curBlock,
      });
      const lastLog = logs.length > 0 ? logs[logs.length - 1] : null;
      return {
        settled: true,
        elapsedWallMs,
        callbackTxHash: lastLog ? lastLog.transactionHash : null,
        callbackBlockNumber: lastLog ? lastLog.blockNumber : null,
        onChainLatencySec: Number(latestRec.latencySeconds),
        spreadBps: Number(latestRec.spreadBps),
        actionType: Number(latestRec.actionType),
        originPriceUsd: Number(latestRec.originPriceE8) / 1e8,
        postPriceUsd: Number(latestRec.postPriceE8) / 1e8,
      };
    }
    await sleep(250);
  }
  return { settled: false, elapsedWallMs: Date.now() - tStart };
}

async function findLatestReactorDispatchTx(lasnaProvider, reactorAddr, reactorAbi) {
  const iface = new ethers.Interface(reactorAbi);
  const dispatchTopic = iface.getEvent("OmniDecisionDispatched").topicHash;
  const curBlock = await lasnaProvider.getBlockNumber();
  const logs = await lasnaProvider.getLogs({
    address: reactorAddr,
    topics: [dispatchTopic],
    fromBlock: Math.max(0, curBlock - 150),
    toBlock: curBlock,
  });
  if (logs.length === 0) return null;
  const last = logs[logs.length - 1];
  return {
    txHash: last.transactionHash,
    blockNumber: last.blockNumber,
  };
}

async function main() {
  const rootDir = path.join(__dirname, "..");
  const artifactsDir = path.join(rootDir, "artifacts");
  const manifestPath = path.join(rootDir, "deployments", "testnet-manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

  const envText = fs.readFileSync(path.join(rootDir, ".env"), "utf8");
  const pk = envText.split("\n").find((l) => l.startsWith("DEPLOYER_PRIVATE_KEY=")).split("=")[1].trim();

  const venueArt = JSON.parse(fs.readFileSync(path.join(artifactsDir, "OmniLiquidityVenue.json"), "utf8"));
  const vaultArt = JSON.parse(fs.readFileSync(path.join(artifactsDir, "OmniExecutionVault.json"), "utf8"));
  const reactorArt = JSON.parse(fs.readFileSync(path.join(artifactsDir, "OmniPulseReactor.json"), "utf8"));

  const baseProvider = new ethers.JsonRpcProvider("https://sepolia.base.org");
  const uniProvider = new ethers.JsonRpcProvider("https://sepolia.unichain.org");
  const lasnaProvider = new ethers.JsonRpcProvider("https://lasna-rpc.rnk.dev/");

  const baseWallet = new ethers.Wallet(pk, baseProvider);
  const uniWallet = new ethers.Wallet(pk, uniProvider);
  const lasnaWallet = new ethers.Wallet(pk, lasnaProvider);

  const baseVenue = new ethers.Contract(manifest.contracts.baseVenue.address, venueArt.abi, baseWallet);
  const uniVenue = new ethers.Contract(manifest.contracts.unichainVenue.address, venueArt.abi, uniWallet);
  const baseVault = new ethers.Contract(manifest.contracts.baseVault.address, vaultArt.abi, baseWallet);
  const uniVault = new ethers.Contract(manifest.contracts.unichainVault.address, vaultArt.abi, uniWallet);
  const reactor = new ethers.Contract(manifest.contracts.reactor.address, reactorArt.abi, lasnaWallet);

  console.log("=== Clearing any outstanding proxy/system debt & raising callbackGasLimit to 950,000 ===");
  await Promise.all([
    baseVault.settleOutstandingDebt().then((t) => t.wait(1)),
    uniVault.settleOutstandingDebt().then((t) => t.wait(1)),
    reactor.settleOutstandingDebt().then((t) => t.wait(1)),
  ]);
  const txUpd = await reactor.updateRiskThresholds(35, 3450_00000000n, 3900_00000000n, 900, 950000);
  await txUpd.wait(1);
  console.log("  Updated callbackGasLimit = 950,000:", txUpd.hash);

  // Reset both venues cleanly to $3,650.00 equilibrium
  console.log("=== Resetting Base & Unichain Liquidity Pools to $3,650.00 Equilibrium ===");
  await (await uniVenue.setExactPoolState(3650_00000000n, 2_200_000_000000n, true)).wait(1);
  await (await baseVenue.setExactPoolState(3650_00000000n, 2_800_000_000000n, true)).wait(1);
  await sleep(4000);

  const loops = [];

  console.log("\n=== LOOP #1: Base Sepolia (200ms Denim) Whale Buy Shock (+118 bps -> $3,693) => Cross-Rollup Arbitrage ===");
  const basePrev1 = Number(await baseVault.totalExecutions());
  const uniPrev1 = Number(await uniVault.totalExecutions());
  const tSend1 = Date.now();
  const tx1 = await baseVenue.recordSwapImpulse(43_00000000n, 150_000_000000n);
  const rcpt1 = await tx1.wait(1);
  const tConf1 = Date.now() - tSend1;
  console.log(`  Origin Swap confirmed on Base Sepolia in ${tConf1}ms: ${tx1.hash}`);

  const [baseRes1, uniRes1] = await Promise.all([
    waitForVaultExecution(baseVault, basePrev1, baseProvider, manifest.contracts.baseVault.address, vaultArt.abi),
    waitForVaultExecution(uniVault, uniPrev1, uniProvider, manifest.contracts.unichainVault.address, vaultArt.abi),
  ]);
  const rTx1 = await findLatestReactorDispatchTx(lasnaProvider, manifest.contracts.reactor.address, reactorArt.abi);
  console.log("  Loop #1 Base Callback:", baseRes1);
  console.log("  Loop #1 Unichain Callback:", uniRes1);
  console.log("  Loop #1 Reactor Dispatch:", rTx1);

  loops.push({
    loopId: 1,
    scenario: "Base Sepolia 200ms Whale Buy Dislocation (+118 bps Cross-Rollup Arbitrage)",
    originChain: "Base Sepolia (84532)",
    originTxHash: tx1.hash,
    originBlockNumber: rcpt1.blockNumber,
    originConfirmMs: tConf1,
    reactiveTxHash: rTx1 ? rTx1.txHash : null,
    reactiveBlockNumber: rTx1 ? rTx1.blockNumber : null,
    baseCallback: baseRes1,
    unichainCallback: uniRes1,
  });

  await sleep(2000);

  console.log("\n=== LOOP #2: Unichain Sepolia (1s) Sell Shock (-98 bps) => Reverse Cross-Rollup Arbitrage ===");
  const basePrev2 = Number(await baseVault.totalExecutions());
  const uniPrev2 = Number(await uniVault.totalExecutions());
  const tSend2 = Date.now();
  const tx2 = await uniVenue.recordSwapImpulse(-45_00000000n, -100_000_000000n);
  const rcpt2 = await tx2.wait(1);
  const tConf2 = Date.now() - tSend2;
  console.log(`  Origin Swap confirmed on Unichain Sepolia in ${tConf2}ms: ${tx2.hash}`);

  const [baseRes2, uniRes2] = await Promise.all([
    waitForVaultExecution(baseVault, basePrev2, baseProvider, manifest.contracts.baseVault.address, vaultArt.abi),
    waitForVaultExecution(uniVault, uniPrev2, uniProvider, manifest.contracts.unichainVault.address, vaultArt.abi),
  ]);
  const rTx2 = await findLatestReactorDispatchTx(lasnaProvider, manifest.contracts.reactor.address, reactorArt.abi);
  console.log("  Loop #2 Base Callback:", baseRes2);
  console.log("  Loop #2 Unichain Callback:", uniRes2);
  console.log("  Loop #2 Reactor Dispatch:", rTx2);

  loops.push({
    loopId: 2,
    scenario: "Unichain Sepolia 1s Liquidity Sell Shock (Reverse Cross-Rollup Arbitrage)",
    originChain: "Unichain Sepolia (1301)",
    originTxHash: tx2.hash,
    originBlockNumber: rcpt2.blockNumber,
    originConfirmMs: tConf2,
    reactiveTxHash: rTx2 ? rTx2.txHash : null,
    reactiveBlockNumber: rTx2 ? rTx2.blockNumber : null,
    baseCallback: baseRes2,
    unichainCallback: uniRes2,
  });

  await sleep(2000);

  console.log("\n=== LOOP #3: Base Sepolia Flash-Crash to $3,415 (<= $3,450 Stop-Loss) => Autonomous LP Circuit Breaker ===");
  const basePrev3 = Number(await baseVault.totalExecutions());
  const tSend3 = Date.now();
  const tx3 = await baseVenue.setExactPoolState(3415_00000000n, 2_400_000_000000n, false);
  const rcpt3 = await tx3.wait(1);
  const tConf3 = Date.now() - tSend3;
  console.log(`  Flash-Crash confirmed on Base Sepolia in ${tConf3}ms: ${tx3.hash}`);

  const baseRes3 = await waitForVaultExecution(
    baseVault,
    basePrev3,
    baseProvider,
    manifest.contracts.baseVault.address,
    vaultArt.abi
  );
  const rTx3 = await findLatestReactorDispatchTx(lasnaProvider, manifest.contracts.reactor.address, reactorArt.abi);
  const lpStatusAfter = Number(await baseVenue.lpProtectionStatus());
  console.log("  Loop #3 Stop-Loss Callback:", baseRes3, "lpProtectionStatus:", lpStatusAfter);

  loops.push({
    loopId: 3,
    scenario: "Base Sepolia Flash-Crash ($3,415 <= $3,450 Band) => Autonomous LP Stop-Loss Hedge",
    originChain: "Base Sepolia (84532)",
    originTxHash: tx3.hash,
    originBlockNumber: rcpt3.blockNumber,
    originConfirmMs: tConf3,
    reactiveTxHash: rTx3 ? rTx3.txHash : null,
    reactiveBlockNumber: rTx3 ? rTx3.blockNumber : null,
    baseCallback: baseRes3,
    lpProtectionStatusAfter: lpStatusAfter,
  });

  manifest.generatedAtUtc = new Date().toISOString();
  manifest.loops = loops;
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");
  console.log(`\n=== UPDATED VERIFIED MANIFEST AT ${manifestPath} ===`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

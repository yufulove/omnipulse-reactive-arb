const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function deployContract(wallet, artifact, args = [], valueEth = "0") {
  const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, wallet);
  const overrides = valueEth !== "0" ? { value: ethers.parseEther(valueEth) } : {};
  const contract = await factory.deploy(...args, overrides);
  const deployTx = contract.deploymentTransaction();
  const receipt = await deployTx.wait(1);
  return {
    contract,
    address: await contract.getAddress(),
    txHash: deployTx.hash,
    blockNumber: receipt.blockNumber,
  };
}

async function waitForVaultExecution(vault, prevCount, provider, vaultAddr, vaultAbi, fromBlock, timeoutMs = 75000) {
  const tStart = Date.now();
  const iface = new ethers.Interface(vaultAbi);
  const settledTopic = iface.getEvent("OmniCallbackSettled").topicHash;

  while (Date.now() - tStart < timeoutMs) {
    const count = Number(await vault.totalExecutions());
    if (count > prevCount) {
      const elapsedWallMs = Date.now() - tStart;
      const latestRec = await vault.getReceipt(count - 1);
      const curBlock = await provider.getBlockNumber();
      const logs = await provider.getLogs({
        address: vaultAddr,
        topics: [settledTopic],
        fromBlock: Math.max(0, fromBlock - 5),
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
    await sleep(300);
  }
  return { settled: false, elapsedWallMs: Date.now() - tStart };
}

async function findLatestReactorDispatchTx(lasnaProvider, reactorAddr, reactorAbi, fromBlock) {
  const iface = new ethers.Interface(reactorAbi);
  const dispatchTopic = iface.getEvent("OmniDecisionDispatched").topicHash;
  const curBlock = await lasnaProvider.getBlockNumber();
  const logs = await lasnaProvider.getLogs({
    address: reactorAddr,
    topics: [dispatchTopic],
    fromBlock: Math.max(0, fromBlock - 5),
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
  const deployDir = path.join(rootDir, "deployments");
  fs.mkdirSync(deployDir, { recursive: true });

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

  const BASE_CHAIN_ID = 84532;
  const UNI_CHAIN_ID = 1301;
  const LASNA_CHAIN_ID = 5318007;
  const BASE_CALLBACK_PROXY = "0x476F44b11F5C942c58f4c8E3d0300E5710743585";
  const UNI_CALLBACK_PROXY = "0x775c9B990ADe401060B78D0e98684eEf8d2466C1";

  console.log("=== STEP 1: Deploying Origin Liquidity Venues on Base Sepolia & Unichain Sepolia ===");
  const [baseVenueDep, uniVenueDep] = await Promise.all([
    deployContract(baseWallet, venueArt, [BASE_CHAIN_ID, 3650_00000000n, 2_800_000_000000n]),
    deployContract(uniWallet, venueArt, [UNI_CHAIN_ID, 3650_00000000n, 2_200_000_000000n]),
  ]);
  console.log("  Base Venue:", baseVenueDep.address, "tx:", baseVenueDep.txHash);
  console.log("  Unichain Venue:", uniVenueDep.address, "tx:", uniVenueDep.txHash);

  console.log("\n=== STEP 2: Deploying OmniPulseReactor on Reactive Lasna Omni (funded with 0.9 lREACT) ===");
  // minSpreadBps = 35, stopLoss = $3,450, takeProfit = $3,900, maxSkew = 900s, gasLimit = 950_000
  const reactorDep = await deployContract(
    lasnaWallet,
    reactorArt,
    [35, 3450_00000000n, 3900_00000000n, 900, 950000],
    "0.9"
  );
  console.log("  Lasna OmniPulseReactor:", reactorDep.address, "tx:", reactorDep.txHash);

  console.log("\n=== STEP 3: Deploying Authenticated OmniExecutionVaults on Base Sepolia & Unichain Sepolia ===");
  // cooldownSeconds = 0 (allow rapid high-frequency execution), maxLatencyWindowSeconds = 600
  const [baseVaultDep, uniVaultDep] = await Promise.all([
    deployContract(
      baseWallet,
      vaultArt,
      [BASE_CALLBACK_PROXY, reactorDep.address, baseVenueDep.address, 0, 600],
      "0.0045"
    ),
    deployContract(
      uniWallet,
      vaultArt,
      [UNI_CALLBACK_PROXY, reactorDep.address, uniVenueDep.address, 0, 600],
      "0.0045"
    ),
  ]);
  console.log("  Base ExecutionVault:", baseVaultDep.address, "tx:", baseVaultDep.txHash);
  console.log("  Unichain ExecutionVault:", uniVaultDep.address, "tx:", uniVaultDep.txHash);

  console.log("\n=== STEP 4: Authorizing ExecutionVaults & Subscribing Reactive Omni Routes ===");
  const [txAuthBase, txAuthUni] = await Promise.all([
    baseVenueDep.contract.setExecutionVault(baseVaultDep.address).then((t) => t.wait(1)),
    uniVenueDep.contract.setExecutionVault(uniVaultDep.address).then((t) => t.wait(1)),
  ]);
  console.log("  Authorized Base & Unichain vaults:", txAuthBase.hash, txAuthUni.hash);

  const txSub = await reactorDep.contract.configureRoutes(
    BASE_CHAIN_ID,
    baseVenueDep.address,
    baseVaultDep.address,
    UNI_CHAIN_ID,
    uniVenueDep.address,
    uniVaultDep.address
  );
  const subRcpt = await txSub.wait(1);
  console.log("  Subscribed Dual-Rollup Routes on Lasna Omni:", subRcpt.hash);
  await sleep(2500);

  const loops = [];

  console.log("\n=== STEP 5A: Warmup Unichain Quote Baseline ($3,651.00) ===");
  const txWarm = await uniVenueDep.contract.recordSwapImpulse(1_00000000n, 0);
  await txWarm.wait(1);
  console.log("  Unichain baseline tick tx:", txWarm.hash);
  // Wait until reactor observes baseline event
  for (let i = 0; i < 30; i++) {
    const obs = Number(await reactorDep.contract.totalEventsObserved());
    if (obs >= 1) {
      console.log("  Reactor observed Unichain baseline tick! totalEventsObserved =", obs);
      break;
    }
    await sleep(500);
  }

  console.log("\n=== LOOP #1: Base Sepolia (200ms Denim) Whale Buy Shock (+115 bps -> $3,693) => Dual-Rollup Arbitrage ===");
  const baseStartBlk = await baseProvider.getBlockNumber();
  const uniStartBlk = await uniProvider.getBlockNumber();
  const lasnaStartBlk = await lasnaProvider.getBlockNumber();
  const basePrevExec = Number(await baseVaultDep.contract.totalExecutions());
  const uniPrevExec = Number(await uniVaultDep.contract.totalExecutions());

  const tLoop1Send = Date.now();
  const txShock1 = await baseVenueDep.contract.recordSwapImpulse(43_00000000n, 150_000_000000n);
  const rcptShock1 = await txShock1.wait(1);
  const tOriginConfirmedMs = Date.now() - tLoop1Send;
  console.log(`  Origin Swap confirmed on Base Sepolia in ${tOriginConfirmedMs}ms: ${txShock1.hash}`);

  const [baseRes1, uniRes1] = await Promise.all([
    waitForVaultExecution(baseVaultDep.contract, basePrevExec, baseProvider, baseVaultDep.address, vaultArt.abi, baseStartBlk),
    waitForVaultExecution(uniVaultDep.contract, uniPrevExec, uniProvider, uniVaultDep.address, vaultArt.abi, uniStartBlk),
  ]);
  const reactorTx1 = await findLatestReactorDispatchTx(lasnaProvider, reactorDep.address, reactorArt.abi, lasnaStartBlk);
  console.log("  Loop #1 Base Callback:", baseRes1);
  console.log("  Loop #1 Unichain Callback:", uniRes1);
  console.log("  Loop #1 Reactor Dispatch:", reactorTx1);

  loops.push({
    loopId: 1,
    scenario: "Base Sepolia 200ms Whale Buy Dislocation (+115 bps Cross-Rollup Arbitrage)",
    originChain: "Base Sepolia (84532)",
    originTxHash: txShock1.hash,
    originBlockNumber: rcptShock1.blockNumber,
    originConfirmMs: tOriginConfirmedMs,
    reactiveTxHash: reactorTx1 ? reactorTx1.txHash : null,
    reactiveBlockNumber: reactorTx1 ? reactorTx1.blockNumber : null,
    baseCallback: baseRes1,
    unichainCallback: uniRes1,
  });

  console.log("\n=== LOOP #2: Unichain Sepolia (1s) Sell Impulse (-95 bps) => Reverse Cross-Rollup Arbitrage ===");
  const baseStartBlk2 = await baseProvider.getBlockNumber();
  const uniStartBlk2 = await uniProvider.getBlockNumber();
  const lasnaStartBlk2 = await lasnaProvider.getBlockNumber();
  const basePrevExec2 = Number(await baseVaultDep.contract.totalExecutions());
  const uniPrevExec2 = Number(await uniVaultDep.contract.totalExecutions());

  const tLoop2Send = Date.now();
  const txShock2 = await uniVenueDep.contract.recordSwapImpulse(-36_00000000n, -80_000_000000n);
  const rcptShock2 = await txShock2.wait(1);
  const tOriginConfirmedMs2 = Date.now() - tLoop2Send;
  console.log(`  Origin Swap confirmed on Unichain Sepolia in ${tOriginConfirmedMs2}ms: ${txShock2.hash}`);

  const [baseRes2, uniRes2] = await Promise.all([
    waitForVaultExecution(baseVaultDep.contract, basePrevExec2, baseProvider, baseVaultDep.address, vaultArt.abi, baseStartBlk2),
    waitForVaultExecution(uniVaultDep.contract, uniPrevExec2, uniProvider, uniVaultDep.address, vaultArt.abi, uniStartBlk2),
  ]);
  const reactorTx2 = await findLatestReactorDispatchTx(lasnaProvider, reactorDep.address, reactorArt.abi, lasnaStartBlk2);
  console.log("  Loop #2 Base Callback:", baseRes2);
  console.log("  Loop #2 Unichain Callback:", uniRes2);

  loops.push({
    loopId: 2,
    scenario: "Unichain Sepolia 1s Liquidity Sell Shock (Reverse Cross-Rollup Arbitrage)",
    originChain: "Unichain Sepolia (1301)",
    originTxHash: txShock2.hash,
    originBlockNumber: rcptShock2.blockNumber,
    originConfirmMs: tOriginConfirmedMs2,
    reactiveTxHash: reactorTx2 ? reactorTx2.txHash : null,
    reactiveBlockNumber: reactorTx2 ? reactorTx2.blockNumber : null,
    baseCallback: baseRes2,
    unichainCallback: uniRes2,
  });

  console.log("\n=== LOOP #3: Base Sepolia Flash-Crash to $3,415 (<= $3,450 Stop-Loss) => Autonomous LP Circuit Breaker ===");
  const baseStartBlk3 = await baseProvider.getBlockNumber();
  const lasnaStartBlk3 = await lasnaProvider.getBlockNumber();
  const basePrevExec3 = Number(await baseVaultDep.contract.totalExecutions());

  const tLoop3Send = Date.now();
  const txShock3 = await baseVenueDep.contract.setExactPoolState(3415_00000000n, 2_400_000_000000n, false);
  const rcptShock3 = await txShock3.wait(1);
  const tOriginConfirmedMs3 = Date.now() - tLoop3Send;
  console.log(`  Flash-Crash confirmed on Base Sepolia in ${tOriginConfirmedMs3}ms: ${txShock3.hash}`);

  const baseRes3 = await waitForVaultExecution(
    baseVaultDep.contract,
    basePrevExec3,
    baseProvider,
    baseVaultDep.address,
    vaultArt.abi,
    baseStartBlk3
  );
  const reactorTx3 = await findLatestReactorDispatchTx(lasnaProvider, reactorDep.address, reactorArt.abi, lasnaStartBlk3);
  const lpStatusAfter = Number(await baseVenueDep.contract.lpProtectionStatus());
  console.log("  Loop #3 Stop-Loss Callback:", baseRes3, "lpProtectionStatus:", lpStatusAfter);

  loops.push({
    loopId: 3,
    scenario: "Base Sepolia Flash-Crash ($3,415 <= $3,450 Band) => Autonomous LP Stop-Loss Hedge",
    originChain: "Base Sepolia (84532)",
    originTxHash: txShock3.hash,
    originBlockNumber: rcptShock3.blockNumber,
    originConfirmMs: tOriginConfirmedMs3,
    reactiveTxHash: reactorTx3 ? reactorTx3.txHash : null,
    reactiveBlockNumber: reactorTx3 ? reactorTx3.blockNumber : null,
    baseCallback: baseRes3,
    lpProtectionStatusAfter: lpStatusAfter,
  });

  const manifest = {
    deployed: true,
    generatedAtUtc: new Date().toISOString(),
    deployer: baseWallet.address,
    networks: {
      baseSepolia: { chainId: BASE_CHAIN_ID, blockCadenceMs: 200, explorer: "https://sepolia.basescan.org" },
      reactiveLasnaOmni: { chainId: LASNA_CHAIN_ID, blockCadenceMs: 1000, explorer: "https://lasna.reactscan.net" },
      unichainSepolia: { chainId: UNI_CHAIN_ID, blockCadenceMs: 1000, explorer: "https://sepolia.uniscan.xyz" },
    },
    contracts: {
      baseVenue: {
        name: "OmniLiquidityVenue (Base Sepolia)",
        chainId: BASE_CHAIN_ID,
        address: baseVenueDep.address,
        deployTxHash: baseVenueDep.txHash,
        explorerUrl: `https://sepolia.basescan.org/address/${baseVenueDep.address}`,
      },
      baseVault: {
        name: "OmniExecutionVault (Base Sepolia)",
        chainId: BASE_CHAIN_ID,
        address: baseVaultDep.address,
        deployTxHash: baseVaultDep.txHash,
        explorerUrl: `https://sepolia.basescan.org/address/${baseVaultDep.address}`,
      },
      reactor: {
        name: "OmniPulseReactor (Reactive Lasna Omni)",
        chainId: LASNA_CHAIN_ID,
        address: reactorDep.address,
        deployTxHash: reactorDep.txHash,
        subscribeTxHash: subRcpt.hash,
        explorerUrl: `https://lasna.reactscan.net/address/${reactorDep.address}`,
      },
      unichainVenue: {
        name: "OmniLiquidityVenue (Unichain Sepolia)",
        chainId: UNI_CHAIN_ID,
        address: uniVenueDep.address,
        deployTxHash: uniVenueDep.txHash,
        explorerUrl: `https://sepolia.uniscan.xyz/address/${uniVenueDep.address}`,
      },
      unichainVault: {
        name: "OmniExecutionVault (Unichain Sepolia)",
        chainId: UNI_CHAIN_ID,
        address: uniVaultDep.address,
        deployTxHash: uniVaultDep.txHash,
        explorerUrl: `https://sepolia.uniscan.xyz/address/${uniVaultDep.address}`,
      },
    },
    loops,
  };

  const manifestPath = path.join(deployDir, "testnet-manifest.json");
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");
  console.log(`\n=== SAVED FULL MANIFEST TO ${manifestPath} ===`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

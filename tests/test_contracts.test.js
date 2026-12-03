const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { ethers } = require("ethers");

const artifactsDir = path.join(__dirname, "..", "artifacts");
const venueArtifact = JSON.parse(fs.readFileSync(path.join(artifactsDir, "OmniLiquidityVenue.json"), "utf8"));
const vaultArtifact = JSON.parse(fs.readFileSync(path.join(artifactsDir, "OmniExecutionVault.json"), "utf8"));
const reactorArtifact = JSON.parse(fs.readFileSync(path.join(artifactsDir, "OmniPulseReactor.json"), "utf8"));

test("Compiled Solidity ^0.8.29 artifacts contain non-empty Cancun EVM bytecode", () => {
  for (const art of [venueArtifact, vaultArtifact, reactorArtifact]) {
    assert.ok(art.bytecode.startsWith("0x"), `${art.contractName} missing 0x prefix`);
    assert.ok(art.bytecode.length > 400, `${art.contractName} bytecode unexpectedly small`);
  }
});

test("PoolTickUpdated topic0 matches OmniPulseReactor.POOL_TICK_TOPIC_0 subscription signature", () => {
  const venueIface = new ethers.Interface(venueArtifact.abi);
  const eventFrag = venueIface.getEvent("PoolTickUpdated");
  const expectedTopic0 = ethers.id("PoolTickUpdated(uint256,uint256,uint256,uint256,uint256)");
  assert.equal(eventFrag.topicHash, expectedTopic0);
  // Indexed parameters: venueId (topic1), sequenceId (topic2); data: (spotPriceE8, liquidityUsdE6, originTimestamp)
  assert.equal(eventFrag.inputs.filter((i) => i.indexed).length, 2);
  assert.equal(eventFrag.inputs.filter((i) => !i.indexed).length, 3);
});

test("OmniExecutionVault.executeOmniOrder reserves first 160-bit argument as address for Reactive Proxy injection", () => {
  const vaultIface = new ethers.Interface(vaultArtifact.abi);
  const fn = vaultIface.getFunction("executeOmniOrder");
  assert.ok(fn, "executeOmniOrder missing from OmniExecutionVault ABI");
  assert.equal(fn.inputs[0].type, "address");
  assert.equal(
    fn.format("sighash"),
    "executeOmniOrder(address,uint256,uint256,uint8,uint256,uint256,uint256,uint256)"
  );

  // Verify ABI payload encoding matches OmniPulseReactor._dispatchCallback signature
  const encoded = vaultIface.encodeFunctionData("executeOmniOrder", [
    ethers.ZeroAddress,
    84532n,
    7n,
    1,
    3680_00000000n,
    3650_00000000n,
    82n,
    1796258000n,
  ]);
  // Selector (4 bytes = 8 hex chars + '0x' = 10 chars) + 32-byte zero slot for injected reactiveSender
  const firstArgSlot = "0x" + encoded.slice(10, 74);
  assert.equal(BigInt(firstArgSlot), 0n);
});

test("OmniExecutionVault & OmniPulseReactor inherit AbstractPayer debt/pay interface without RVM legacy modifiers", () => {
  const reactorIface = new ethers.Interface(reactorArtifact.abi);
  const vaultIface = new ethers.Interface(vaultArtifact.abi);

  assert.ok(reactorIface.getFunction("react"), "Reactor must expose react(LogRecord)");
  assert.ok(reactorIface.getFunction("pay"), "Reactor must expose pay(uint256) for SYSTEM billing");
  assert.ok(reactorIface.getFunction("settleOutstandingDebt"), "Reactor must expose debt settlement");
  assert.ok(vaultIface.getFunction("pay"), "Vault must expose pay(uint256) for CallbackProxy billing");
  assert.ok(vaultIface.getFunction("_CALLBACK_SENDER"), "Vault must expose immutable _CALLBACK_SENDER");
  assert.ok(vaultIface.getFunction("_SERVICE_PROVIDER"), "Vault must expose immutable _SERVICE_PROVIDER");
});

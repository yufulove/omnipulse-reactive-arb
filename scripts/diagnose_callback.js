const { ethers } = require("ethers");
const fs = require("fs");
const path = require("path");

async function main() {
  const lasna = new ethers.JsonRpcProvider("https://lasna-rpc.rnk.dev/");
  const base = new ethers.JsonRpcProvider("https://sepolia.base.org");
  const uni = new ethers.JsonRpcProvider("https://sepolia.unichain.org");

  const rxTx = await lasna.getTransactionReceipt("0xc15c1147c2b56bc03f1f3d9a8aa461ced448e69273199ba313a4a5cc1377320f");
  console.log("Reactor Tx status:", rxTx.status, "logs count:", rxTx.logs.length);
  for (const lg of rxTx.logs) {
    console.log("  log addr:", lg.address, "topics:", lg.topics, "data:", lg.data.slice(0, 140));
  }

  const proxyAbi = [
    "function debt(address) view returns (uint256)",
    "function reserves(address) view returns (uint256)",
    "function depositTo(address) external payable",
  ];
  const sys = new ethers.Contract("0x8888888888888888888888888888888888888888", proxyAbi, lasna);
  const baseProxy = new ethers.Contract("0x476F44b11F5C942c58f4c8E3d0300E5710743585", proxyAbi, base);
  const uniProxy = new ethers.Contract("0x775c9B990ADe401060B78D0e98684eEf8d2466C1", proxyAbi, uni);

  const reactorAddr = "0xFb76499f2B821a48598Fe12969061AdBD71c616e";
  const uniVaultAddr = "0xB835586302d20cAF0ca95087aD51c5816dB9AACc";
  const baseVaultAddr = "0xB835586302d20cAF0ca95087aD51c5816dB9AACc";

  console.log("Reactor Lasna debt:", ethers.formatEther(await sys.debt(reactorAddr)), "reserves:", ethers.formatEther(await sys.reserves(reactorAddr)));
  console.log("BaseVault debt:", ethers.formatEther(await baseProxy.debt(baseVaultAddr)), "reserves:", ethers.formatEther(await baseProxy.reserves(baseVaultAddr)));
  console.log("UniVault debt:", ethers.formatEther(await uniProxy.debt(uniVaultAddr)), "reserves:", ethers.formatEther(await uniProxy.reserves(uniVaultAddr)));

  // Also check if any tx hit baseVaultAddr or baseProxy recently!
  const bCode = await base.getCode(baseVaultAddr);
  console.log("BaseVault code len:", (bCode.length - 2) / 2);
}

main().catch(console.error);

const { ethers } = require("ethers");

async function main() {
  const base = new ethers.JsonRpcProvider("https://sepolia.base.org");
  const uni = new ethers.JsonRpcProvider("https://sepolia.unichain.org");

  const vaultAbi = [
    "function totalExecutions() view returns (uint256)",
    "function _CALLBACK_SENDER() view returns (address)",
    "function _SERVICE_PROVIDER() view returns (address)",
    "function venue() view returns (address)",
  ];
  const venueAbi = [
    "function executionVault() view returns (address)",
    "function spotPriceE8() view returns (uint256)",
    "function totalRebalances() view returns (uint256)",
  ];

  const baseVaultAddr = "0xB835586302d20cAF0ca95087aD51c5816dB9AACc";
  const uniVaultAddr = "0xB835586302d20cAF0ca95087aD51c5816dB9AACc";
  const venueAddr = "0xFb76499f2B821a48598Fe12969061AdBD71c616e";

  const bv = new ethers.Contract(baseVaultAddr, vaultAbi, base);
  const uv = new ethers.Contract(uniVaultAddr, vaultAbi, uni);
  const bven = new ethers.Contract(venueAddr, venueAbi, base);
  const uven = new ethers.Contract(venueAddr, venueAbi, uni);

  console.log("BaseVault totalExecutions:", Number(await bv.totalExecutions()), "bal:", ethers.formatEther(await base.getBalance(baseVaultAddr)));
  console.log("  _CALLBACK_SENDER:", await bv._CALLBACK_SENDER(), "_SERVICE_PROVIDER:", await bv._SERVICE_PROVIDER());
  console.log("  BaseVenue.executionVault:", await bven.executionVault(), "totalRebalances:", Number(await bven.totalRebalances()));

  console.log("UniVault totalExecutions:", Number(await uv.totalExecutions()), "bal:", ethers.formatEther(await uni.getBalance(uniVaultAddr)));
  console.log("  UniVenue.executionVault:", await uven.executionVault(), "totalRebalances:", Number(await uven.totalRebalances()));

  // Check recent logs on Unichain Proxy (fewer blocks, 1s/blk)
  const uCur = await uni.getBlockNumber();
  const uLogs = await uni.getLogs({
    address: "0x775c9B990ADe401060B78D0e98684eEf8d2466C1",
    fromBlock: uCur - 400,
    toBlock: uCur,
  });
  console.log("UniProxy recent logs:", uLogs.length);
  for (const lg of uLogs.slice(-5)) {
    console.log("  UniProxy tx:", lg.transactionHash, "topics:", lg.topics, "data:", lg.data);
  }

  const bCur = await base.getBlockNumber();
  const bLogs = await base.getLogs({
    address: "0x476F44b11F5C942c58f4c8E3d0300E5710743585",
    fromBlock: bCur - 900,
    toBlock: bCur,
  });
  console.log("BaseProxy recent logs:", bLogs.length);
  for (const lg of bLogs.slice(-5)) {
    console.log("  BaseProxy tx:", lg.transactionHash, "topics:", lg.topics, "data:", lg.data);
  }
}

main().catch(console.error);

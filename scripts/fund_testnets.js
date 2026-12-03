const { ethers } = require("ethers");
const fs = require("fs");
const path = require("path");

async function main() {
  const envPath = path.join(__dirname, "..", ".env");
  const envText = fs.readFileSync(envPath, "utf8");
  const pk = envText
    .split("\n")
    .find((l) => l.startsWith("DEPLOYER_PRIVATE_KEY="))
    .split("=")[1]
    .trim();

  const sepoliaProvider = new ethers.JsonRpcProvider("https://ethereum-sepolia-rpc.publicnode.com");
  const baseProvider = new ethers.JsonRpcProvider("https://sepolia.base.org");
  const uniProvider = new ethers.JsonRpcProvider("https://sepolia.unichain.org");
  const lasnaProvider = new ethers.JsonRpcProvider("https://lasna-rpc.rnk.dev/");

  const wallet = new ethers.Wallet(pk, sepoliaProvider);
  console.log("Deployer:", wallet.address);

  const l2BridgeAbi = ["function OTHER_BRIDGE() view returns (address)"];
  const baseL2Bridge = new ethers.Contract("0x4200000000000000000000000000000000000010", l2BridgeAbi, baseProvider);
  const uniL2Bridge = new ethers.Contract("0x4200000000000000000000000000000000000010", l2BridgeAbi, uniProvider);

  const baseL1BridgeAddr = await baseL2Bridge.OTHER_BRIDGE();
  const uniL1BridgeAddr = await uniL2Bridge.OTHER_BRIDGE();
  console.log("Verified Base Sepolia L1StandardBridge on Sepolia:", baseL1BridgeAddr);
  console.log("Verified Unichain Sepolia L1StandardBridge on Sepolia:", uniL1BridgeAddr);

  const reactiveFaucetAddr = "0x9b9BB25f1A81078C544C829c5EB7822d747Cf434";
  for (const [label, addr] of [
    ["ReactiveFaucetL1", reactiveFaucetAddr],
    ["BaseL1Bridge", baseL1BridgeAddr],
    ["UniL1Bridge", uniL1BridgeAddr],
  ]) {
    const code = await sepoliaProvider.getCode(addr);
    if (code === "0x") throw new Error(`No contract code at ${label} (${addr})`);
    console.log(`  Confirmed ${label} bytecode length: ${(code.length - 2) / 2} bytes`);
  }

  const faucet = new ethers.Contract(
    reactiveFaucetAddr,
    ["function request(address receiver) external payable"],
    wallet
  );
  console.log("1/3 Sending 0.020 Sepolia ETH -> ReactiveFaucetL1 (2.0 lREACT)...");
  const tx1 = await faucet.request(wallet.address, { value: ethers.parseEther("0.020") });
  console.log("  tx1:", tx1.hash);
  await tx1.wait(1);

  const l1BridgeAbi = ["function bridgeETH(uint32 _minGasLimit, bytes calldata _extraData) external payable"];
  const baseBridge = new ethers.Contract(baseL1BridgeAddr, l1BridgeAbi, wallet);
  console.log("2/3 Bridging 0.014 Sepolia ETH -> Base Sepolia...");
  const tx2 = await baseBridge.bridgeETH(200000, "0x", { value: ethers.parseEther("0.014") });
  console.log("  tx2:", tx2.hash);
  await tx2.wait(1);

  const uniBridge = new ethers.Contract(uniL1BridgeAddr, l1BridgeAbi, wallet);
  console.log("3/3 Bridging 0.012 Sepolia ETH -> Unichain Sepolia...");
  const tx3 = await uniBridge.bridgeETH(200000, "0x", { value: ethers.parseEther("0.012") });
  console.log("  tx3:", tx3.hash);
  await tx3.wait(1);

  console.log("---Post-Tx Balances (bridges finalize in ~60-120s)---");
  console.log("Sepolia ETH:", ethers.formatEther(await sepoliaProvider.getBalance(wallet.address)));
  console.log("Lasna lREACT:", ethers.formatEther(await lasnaProvider.getBalance(wallet.address)));
  console.log("Base Sepolia ETH:", ethers.formatEther(await baseProvider.getBalance(wallet.address)));
  console.log("Unichain Sepolia ETH:", ethers.formatEther(await uniProvider.getBalance(wallet.address)));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

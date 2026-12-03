const fs = require("fs");
const path = require("path");
const solc = require("solc");
const { ethers } = require("ethers");

function collectSolFiles(dir, rootDir, sources = {}) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSolFiles(fullPath, rootDir, sources);
    } else if (entry.isFile() && entry.name.endsWith(".sol")) {
      const relKey = path.relative(rootDir, fullPath).replace(/\\/g, "/");
      sources[relKey] = { content: fs.readFileSync(fullPath, "utf8") };
    }
  }
  return sources;
}

async function main() {
  const contractsDir = path.join(__dirname, "..", "contracts");
  const artifactsDir = path.join(__dirname, "..", "artifacts");
  fs.mkdirSync(artifactsDir, { recursive: true });

  const sources = collectSolFiles(contractsDir, contractsDir);
  console.log("Compiling Solidity ^0.8.29 sources:", Object.keys(sources));

  const input = {
    language: "Solidity",
    sources,
    settings: {
      evmVersion: "cancun",
      viaIR: true,
      optimizer: { enabled: true, runs: 200 },
      outputSelection: {
        "*": {
          "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object"],
        },
      },
    },
  };

  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  if (output.errors) {
    let hasError = false;
    for (const err of output.errors) {
      console.log(`[${err.severity.toUpperCase()}] ${err.formattedMessage}`);
      if (err.severity === "error") hasError = true;
    }
    if (hasError) process.exit(1);
  }

  for (const [fileKey, fileContracts] of Object.entries(output.contracts || {})) {
    for (const [contractName, data] of Object.entries(fileContracts)) {
      if (data.evm && data.evm.bytecode && data.evm.bytecode.object) {
        const outPath = path.join(artifactsDir, `${contractName}.json`);
        fs.writeFileSync(
          outPath,
          JSON.stringify(
            {
              contractName,
              sourceName: fileKey,
              abi: data.abi,
              bytecode: "0x" + data.evm.bytecode.object,
            },
            null,
            2
          ),
          "utf8"
        );
        console.log(`Saved artifact: ${contractName}.json (${data.evm.bytecode.object.length / 2} bytes)`);
      }
    }
  }

  // Check bridged balances
  const envText = fs.readFileSync(path.join(__dirname, "..", ".env"), "utf8");
  const addr = envText.split("\n").find((l) => l.startsWith("DEPLOYER_ADDRESS=")).split("=")[1].trim();
  for (const [name, rpc] of [
    ["Lasna Omni (lREACT)", "https://lasna-rpc.rnk.dev/"],
    ["Base Sepolia (ETH)", "https://sepolia.base.org"],
    ["Unichain Sepolia (ETH)", "https://sepolia.unichain.org"],
    ["Ethereum Sepolia (ETH)", "https://ethereum-sepolia-rpc.publicnode.com"],
  ]) {
    const p = new ethers.JsonRpcProvider(rpc);
    const bal = await p.getBalance(addr);
    console.log(`Balance [${name}]: ${ethers.formatEther(bal)}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

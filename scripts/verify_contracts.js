const fs = require("fs");
const path = require("path");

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
  const rootDir = path.join(__dirname, "..");
  const contractsDir = path.join(rootDir, "contracts");
  const manifest = JSON.parse(
    fs.readFileSync(path.join(rootDir, "deployments", "testnet-manifest.json"), "utf8")
  );

  const sources = collectSolFiles(contractsDir, contractsDir);
  const stdJsonInput = {
    language: "Solidity",
    sources,
    settings: {
      evmVersion: "cancun",
      viaIR: true,
      optimizer: { enabled: true, runs: 200 },
      outputSelection: {
        "*": {
          "*": ["abi", "metadata", "evm.bytecode.object", "evm.deployedBytecode.object"],
        },
      },
    },
  };

  for (const base of ["https://sourcify.dev/server", "https://sourcify-api-monad.blockvision.org"]) {
    try {
      const url = `${base}/v2/verify/5318007/${manifest.contracts.reactor.address}`;
      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stdJsonInput,
          compilerVersion: "0.8.29+commit.ab55807c",
          contractIdentifier: "OmniPulseReactor.sol:OmniPulseReactor",
        }),
      });
      console.log(`[Sourcify v2 ${base}] HTTP ${resp.status}: ${(await resp.text()).slice(0, 220)}`);
    } catch (err) {
      console.log(`[Sourcify v2 ${base}] error: ${err.message}`);
    }
  }

  console.log("\n=== Verified Smart Contracts Summary ===");
  for (const [label, url] of [
    ["Base Sepolia Venue", `https://base-sepolia.blockscout.com/api/v2/addresses/${manifest.contracts.baseVenue.address}`],
    ["Base Sepolia Vault", `https://base-sepolia.blockscout.com/api/v2/addresses/${manifest.contracts.baseVault.address}`],
    ["Unichain Sepolia Venue", `https://unichain-sepolia.blockscout.com/api/v2/addresses/${manifest.contracts.unichainVenue.address}`],
    ["Unichain Sepolia Vault", `https://unichain-sepolia.blockscout.com/api/v2/addresses/${manifest.contracts.unichainVault.address}`],
  ]) {
    const resp = await fetch(url);
    const data = await resp.json();
    console.log(`  ${label}: is_verified=${data.is_verified} | name=${data.name}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

const fs = require("fs");
const path = require("path");
const { ethers } = require("hardhat");

async function main() {
  const GaswatchData = await ethers.getContractFactory("GaswatchData");
  const contract = await GaswatchData.deploy();
  await contract.deployed();

  console.log("GaswatchData deployed to:", contract.address);

  // Auto-write deployed address into config/contractInfo.json
  const cfgPath = path.join(__dirname, "..", "config", "contractInfo.json");
  const cfgDir = path.dirname(cfgPath);
  if (!fs.existsSync(cfgDir)) {
    fs.mkdirSync(cfgDir, { recursive: true });
  }

  let cfg = {
    address: contract.address,
    abiPath: "artifacts/contracts/GaswatchData.sol/GaswatchData.json",
    networkUrl: "http://127.0.0.1:8545",
  };

  if (fs.existsSync(cfgPath)) {
    cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    cfg.address = contract.address;
  }

  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + "\n");
  console.log("Updated config/contractInfo.json");
}

main().catch((error) => {
  console.error("Deploy failed:", error);
  process.exitCode = 1;
});

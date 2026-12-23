const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

// Default mnemonic ONLY for local Hardhat dev node (chainId 31337).
// NEVER use this mnemonic or commit real private keys in production.
const DEFAULT_HARDHAT_MNEMONIC =
  "test test test test test test test test test test test junk";

function loadAppConfig() {
  const cfgPath = path.join(__dirname, "..", "config", "appConfig.json");
  return JSON.parse(fs.readFileSync(cfgPath, "utf8"));
}

function loadContractInfo() {
  const infoPath = path.join(__dirname, "..", "config", "contractInfo.json");
  return JSON.parse(fs.readFileSync(infoPath, "utf8"));
}

function loadAbi(abiJsonPath) {
  const p = path.join(__dirname, "..", abiJsonPath);
  if (!fs.existsSync(p)) {
    throw new Error(
      `ABI artifact not found at ${abiJsonPath}. Run: npx hardhat compile`
    );
  }
  const artifact = JSON.parse(fs.readFileSync(p, "utf8"));
  return artifact.abi;
}

function getGaswatchContract(options) {
  const readOnly = options && options.readOnly === true;
  const { address, abiPath, networkUrl } = loadContractInfo();
  if (!address || address === "PASTE_DEPLOYED_CONTRACT_ADDRESS_HERE") {
    throw new Error(
      "Contract address is not configured yet. Run: npx hardhat run scripts/deploy.js --network localhost"
    );
  }
  const abi = loadAbi(abiPath);

  const provider = new ethers.providers.JsonRpcProvider(networkUrl);
  if (readOnly) {
    const contract = new ethers.Contract(address, abi, provider);
    return { contract, provider, wallet: null };
  }

  const wallet = ethers.Wallet.fromMnemonic(DEFAULT_HARDHAT_MNEMONIC).connect(
    provider
  );
  const contract = new ethers.Contract(address, abi, wallet);
  return { contract, provider, wallet };
}

module.exports = { getGaswatchContract, loadAppConfig, loadContractInfo };

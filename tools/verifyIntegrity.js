const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { getGaswatchContract } = require("../src/contractClient");

const LOG_PATH = path.join(__dirname, "..", "offchain", "logs.json");

async function main() {
  if (!fs.existsSync(LOG_PATH)) {
    console.log("No offchain/logs.json found yet. Run processor.js and sensor.js first.");
    return;
  }

  const logs = JSON.parse(fs.readFileSync(LOG_PATH, "utf8"));
  if (!Array.isArray(logs) || logs.length === 0) {
    console.log("offchain/logs.json is empty.");
    return;
  }

  const { contract } = getGaswatchContract({ readOnly: true });
  let matchCount = 0;
  let mismatchCount = 0;

  console.log(`Verifying ${logs.length} off-chain record(s) against blockchain...\n`);

  for (const entry of logs) {
    const recomputedHash = crypto
      .createHash("sha256")
      .update(JSON.stringify(entry.data))
      .digest("hex");

    const rec = await contract.getRecord(entry.recordIndex);
    const onChainDeviceId = rec[0];
    const onChainHash = rec[1];
    const onChainTs = rec[2].toString();

    const isMatch = recomputedHash === onChainHash;
    if (isMatch) {
      matchCount += 1;
      console.log(
        `[MATCH]    Record #${entry.recordIndex} | ${onChainDeviceId} | Status: ${entry.data.status} | LPG: ${entry.data.sensors ? entry.data.sensors.mq6_lpg_ppm : "-"} ppm | ts: ${onChainTs}`
      );
    } else {
      mismatchCount += 1;
      console.log(
        `[MISMATCH] Record #${entry.recordIndex} | ${onChainDeviceId} | TAMPERING DETECTED!`
      );
      console.log(`   Recomputed off-chain hash : ${recomputedHash}`);
      console.log(`   Immutable on-chain hash   : ${onChainHash}`);
    }
  }

  console.log("\nSummary:", { total: logs.length, match: matchCount, mismatch: mismatchCount });
  if (mismatchCount === 0) {
    console.log(
      "Tip: Edit one number inside offchain/logs.json (e.g., change 1450 to 180) and re-run this script or click 'Verify Off-Chain Integrity' on the dashboard."
    );
  }
}

main().catch((e) => {
  console.error("Error:", e.message || e);
  process.exit(1);
});

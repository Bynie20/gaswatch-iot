const fs = require("fs");
const path = require("path");
const mqtt = require("mqtt");
const crypto = require("crypto");
const { getGaswatchContract, loadAppConfig } = require("./src/contractClient");

const appCfg = loadAppConfig();
const BROKER_URL = process.env.BROKER_URL || appCfg.brokerUrl;
const TOPIC = process.env.MQTT_TOPIC || appCfg.topic;
const STORE_MODE = (process.env.STORE_MODE || appCfg.storeMode || "ALL").toUpperCase();
const LOG_PATH = path.join(__dirname, "offchain", "logs.json");

function ensureOffchainDir() {
  const dir = path.dirname(LOG_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function appendOffchainLog(entry) {
  ensureOffchainDir();
  let logs = [];
  if (fs.existsSync(LOG_PATH)) {
    const content = fs.readFileSync(LOG_PATH, "utf8").trim();
    if (content) {
      logs = JSON.parse(content);
    }
  }
  logs.push(entry);
  fs.writeFileSync(LOG_PATH, JSON.stringify(logs, null, 2) + "\n");
}

function printMockWhatsAppAlert(data, hash) {
  console.log("  --------------------------------------------------");
  console.log("  [MOCK WHATSAPP ALERT - SIMULATION ONLY]");
  console.log(`  Location    : ${data.location || "-"} (Node ${data.deviceId})`);
  console.log(`  Severity    : ${data.status}`);
  console.log(`  LPG (MQ-6)  : ${data.sensors ? data.sensors.mq6_lpg_ppm : "-"} ppm`);
  console.log(`  Smoke (MQ-2): ${data.sensors ? data.sensors.mq2_smoke_ppm : "-"} ppm`);
  console.log(`  Flame (IR)  : ${data.sensors && data.sensors.ky026_flame ? "DETECTED" : "CLEAR"}`);
  console.log(
    `  Auto-Action : Buzzer ${data.actuators && data.actuators.buzzer_active ? "ON" : "OFF"} | Relay ${data.actuators ? data.actuators.relay_state : "-"}`
  );
  console.log(`  SHA-256     : ${hash.slice(0, 16)}...${hash.slice(-8)}`);
  console.log("  --------------------------------------------------");
}

const client = mqtt.connect(BROKER_URL, {
  clientId: "gaswatch-processor-" + Math.random().toString(16).slice(2, 8),
  connectTimeout: 10000,
  reconnectPeriod: 2000,
});

// ---- TX queue to avoid nonce / replacement transaction errors ----
let txQueue = Promise.resolve();
function enqueueTx(fn) {
  txQueue = txQueue.then(fn).catch((err) => {
    console.error("[CHAIN] storeData tx failed:", err.message || err);
  });
  return txQueue;
}

async function storeOnChain(payload, rawData) {
  const { contract } = getGaswatchContract();

  console.log(`[CHAIN] Using contract: ${contract.address}`);
  console.log(`[CHAIN] Sending hash for ${payload.deviceId}: ${payload.dataHash}`);

  // EXACTLY 2 arguments: storeData(string,string) (no trailing comma!)
  const tx = await contract.storeData(payload.deviceId, payload.dataHash);
  console.log(`[CHAIN] TX sent: ${tx.hash}`);

  const receipt = await tx.wait(1);
  console.log(
    `[CHAIN] TX mined block #${receipt.blockNumber} (status: ${receipt.status})`
  );

  let recordIndex = null;
  if (receipt.events && receipt.events.length > 0) {
    const ev = receipt.events.find((e) => e.event === "DataStored");
    if (ev && ev.args && ev.args.index !== undefined) {
      recordIndex = ev.args.index.toNumber();
    }
  }
  if (recordIndex === null) {
    const countBN = await contract.getCount();
    recordIndex = countBN.toNumber() - 1;
  }

  appendOffchainLog({
    recordIndex: recordIndex,
    receivedAt: payload.receivedAt,
    dataHash: payload.dataHash,
    txHash: tx.hash,
    blockNumber: receipt.blockNumber,
    data: rawData,
  });
  console.log(
    `[OFFCHAIN] Saved recordIndex=${recordIndex} to offchain/logs.json`
  );
}

client.on("connect", () => {
  console.log(`[BACKEND] Connected to MQTT broker: ${BROKER_URL}`);
  console.log(`[BACKEND] STORE_MODE: ${STORE_MODE} (ALL or ALERTS_ONLY)`);

  client.subscribe(TOPIC, { qos: 1 }, (err) => {
    if (err) console.error("[BACKEND] Subscribe error:", err.message);
    else console.log(`[BACKEND] Listening on topic: ${TOPIC}`);
  });
});

client.on("message", (topic, message) => {
  try {
    const raw = message.toString();
    const data = JSON.parse(raw);

    const hash = crypto
      .createHash("sha256")
      .update(JSON.stringify(data))
      .digest("hex");

    const blockchainReadyPayload = {
      deviceId: data.deviceId,
      dataHash: hash,
      receivedAt: new Date().toISOString(),
    };

    console.log("\n[BACKEND] Telemetry received:");
    console.log(
      `  Device: ${data.deviceId} (${data.location || "-"}) | Seq: ${data.seq} | Status: ${data.status}`
    );
    if (data.sensors) {
      console.log(
        `  MQ-6: ${data.sensors.mq6_lpg_ppm} ppm | MQ-2: ${data.sensors.mq2_smoke_ppm} ppm | Flame: ${data.sensors.ky026_flame}`
      );
    }
    console.log(`  SHA256 hash: ${hash}`);

    if (data.status === "CRITICAL" || data.status === "WARNING") {
      printMockWhatsAppAlert(data, hash);
    }

    const shouldStore =
      STORE_MODE === "ALL" ||
      data.status === "CRITICAL" ||
      data.status === "WARNING";

    if (!shouldStore) {
      console.log("[CHAIN] Skipped (STORE_MODE=ALERTS_ONLY and status is SAFE).");
      return;
    }

    enqueueTx(() => storeOnChain(blockchainReadyPayload, data));
  } catch (err) {
    console.error("[BACKEND] Error processing message:", err.message);
    console.error("  Raw message:", message.toString());
  }
});

client.on("reconnect", () => console.log("[BACKEND] Reconnecting to broker..."));
client.on("error", (err) => console.error("[BACKEND] MQTT error:", err.message));
client.on("close", () => console.log("[BACKEND] Connection closed."));

process.on("SIGINT", () => {
  client.end(false, () => {
    console.log("\n[BACKEND] Disconnected cleanly.");
    process.exit(0);
  });
});

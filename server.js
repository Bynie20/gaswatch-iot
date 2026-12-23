const express = require("express");
const path = require("path");
const http = require("http");
const fs = require("fs");
const crypto = require("crypto");
const mqtt = require("mqtt");
const { getGaswatchContract, loadAppConfig } = require("./src/contractClient");

const appCfg = loadAppConfig();
const app = express();
const PORT = Number(process.env.PORT) || appCfg.dashboardPort || 3000;

// Hardhat local RPC
const HARDHAT_RPC_HOST = "127.0.0.1";
const HARDHAT_RPC_PORT = 8545;

// MQTT (same broker & topic as sensor.js and processor.js)
const BROKER_URL = process.env.BROKER_URL || appCfg.brokerUrl;
const TOPIC = process.env.MQTT_TOPIC || appCfg.topic;

// In-memory sensor cache & history (last 100 readings, returns last 20 for chart)
const MAX_HISTORY_KEEP = 100;
let latestSensor = null;
let latestSensorUpdatedAt = null;
const latestByDevice = {};
const sensorHistory = [];

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

// Serve ethers v5 UMD build locally (no CDN / MetaMask needed)
app.get("/ethers.js", (req, res) => {
  res.sendFile(
    path.join(__dirname, "node_modules", "ethers", "dist", "ethers.umd.min.js")
  );
});

// Provide GASWATCH thresholds & device list to UI
app.get("/app-config.json", (req, res) => {
  res.json({
    topic: TOPIC,
    devices: appCfg.devices || [],
    lpgThresholdPpm: appCfg.lpgThresholdPpm || 1000,
    lpgWarningPpm: appCfg.lpgWarningPpm || 600,
    smokeThresholdPpm: appCfg.smokeThresholdPpm || 400,
    smokeWarningPpm: appCfg.smokeWarningPpm || 250,
  });
});

// Provide contract address + ABI to the browser UI
app.get("/contract-ui.json", (req, res) => {
  try {
    const cfg = JSON.parse(
      fs.readFileSync(path.join(__dirname, "config", "contractInfo.json"), "utf8")
    );
    const artifact = JSON.parse(
      fs.readFileSync(path.join(__dirname, cfg.abiPath), "utf8")
    );

    res.json({
      address: cfg.address,
      abi: artifact.abi,
    });
  } catch (e) {
    res.status(500).json({
      error: "Failed to read contract config/ABI. Compile and deploy first.",
      detail: e.message,
    });
  }
});

// RPC proxy to Hardhat local node (avoids browser CORS issues)
app.post("/rpc", (req, res) => {
  const data = JSON.stringify(req.body || {});

  const options = {
    hostname: HARDHAT_RPC_HOST,
    port: HARDHAT_RPC_PORT,
    path: "/",
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(data),
    },
  };

  const proxyReq = http.request(options, (proxyRes) => {
    let body = "";
    proxyRes.on("data", (chunk) => (body += chunk));
    proxyRes.on("end", () => {
      res.status(proxyRes.statusCode || 200);
      res.setHeader("Content-Type", "application/json");
      res.send(body);
    });
  });

  proxyReq.on("error", (err) => {
    res.status(502).json({
      error: "RPC proxy failed (is Hardhat node running on 127.0.0.1:8545?)",
      detail: err.message,
    });
  });

  proxyReq.write(data);
  proxyReq.end();
});

// MQTT subscriber feeding live UI cache & chart history
const mqttClient = mqtt.connect(BROKER_URL, {
  clientId: "gaswatch-dashboard-" + Math.random().toString(16).slice(2, 8),
  connectTimeout: 10000,
  reconnectPeriod: 2000,
});

mqttClient.on("connect", () => {
  console.log(`[SERVER] Connected to MQTT broker: ${BROKER_URL}`);
  mqttClient.subscribe(TOPIC, { qos: 1 }, (err) => {
    if (err) console.error("[SERVER] MQTT subscribe error:", err.message);
    else console.log(`[SERVER] Listening on MQTT topic: ${TOPIC}`);
  });
});

mqttClient.on("message", (topic, message) => {
  try {
    const parsed = JSON.parse(message.toString());
    const nowIso = new Date().toISOString();

    latestSensor = parsed;
    latestSensorUpdatedAt = nowIso;

    if (parsed && parsed.deviceId) {
      latestByDevice[parsed.deviceId] = {
        data: parsed,
        updatedAt: nowIso,
      };
    }

    sensorHistory.push({
      deviceId: parsed.deviceId || "unknown",
      location: parsed.location || "-",
      lpgPpm: parsed.sensors ? Number(parsed.sensors.mq6_lpg_ppm) : null,
      smokePpm: parsed.sensors ? Number(parsed.sensors.mq2_smoke_ppm) : null,
      flame: parsed.sensors ? Boolean(parsed.sensors.ky026_flame) : false,
      status: parsed.status || "SAFE",
      timestamp: parsed.timestamp || nowIso,
      receivedAt: nowIso,
    });

    if (sensorHistory.length > MAX_HISTORY_KEEP) {
      sensorHistory.splice(0, sensorHistory.length - MAX_HISTORY_KEEP);
    }
  } catch (_) {
    // ignore malformed payloads on public broker
  }
});

mqttClient.on("reconnect", () => console.log("[SERVER] Reconnecting MQTT..."));
mqttClient.on("error", (err) => console.error("[SERVER] MQTT error:", err.message));

// Endpoint: latest MQTT sensor payload
app.get("/latest-sensor", (req, res) => {
  res.json({
    latest: latestSensor,
    updatedAt: latestSensorUpdatedAt,
    latestByDevice: latestByDevice,
  });
});

// Endpoint: last 20 sensor readings for mini chart (UI Beautification Challenge #4)
app.get("/sensor-history", (req, res) => {
  const deviceFilter = (req.query.deviceId || "").trim();
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
  const filtered = deviceFilter
    ? sensorHistory.filter((item) => item.deviceId === deviceFilter)
    : sensorHistory;

  res.json({
    deviceFilter: deviceFilter || "ALL",
    history: filtered.slice(-limit),
  });
});

// Endpoint: Live anti-tampering check comparing offchain/logs.json vs blockchain hashes
app.get("/integrity-check", async (req, res) => {
  try {
    const logPath = path.join(__dirname, "offchain", "logs.json");
    if (!fs.existsSync(logPath)) {
      return res.json({
        available: false,
        message: "offchain/logs.json belum ada. Jalankan processor.js dan sensor.js terlebih dahulu.",
        results: [],
      });
    }

    const content = fs.readFileSync(logPath, "utf8").trim();
    const logs = content ? JSON.parse(content) : [];
    if (!Array.isArray(logs) || logs.length === 0) {
      return res.json({
        available: false,
        message: "Belum ada record off-chain untuk diverifikasi.",
        results: [],
      });
    }

    const { contract } = getGaswatchContract({ readOnly: true });
    const countBN = await contract.getCount();
    const chainCount = countBN.toNumber();

    // Check latest 20 off-chain entries so verification stays fast
    const slice = logs.slice(-20);
    const results = [];
    let matchCount = 0;
    let mismatchCount = 0;

    for (const entry of slice) {
      if (typeof entry.recordIndex !== "number" || entry.recordIndex >= chainCount) {
        mismatchCount += 1;
        results.push({
          recordIndex: entry.recordIndex,
          deviceId: entry.data ? entry.data.deviceId : "-",
          status: "MISSING_ON_CHAIN",
          match: false,
          note: "Record index not found on current local chain (node may have restarted).",
        });
        continue;
      }

      const recomputedHash = crypto
        .createHash("sha256")
        .update(JSON.stringify(entry.data))
        .digest("hex");

      const rec = await contract.getRecord(entry.recordIndex);
      const onChainHash = rec[1];
      const isMatch = recomputedHash === onChainHash;

      if (isMatch) matchCount += 1;
      else mismatchCount += 1;

      results.push({
        recordIndex: entry.recordIndex,
        deviceId: rec[0],
        lpgPpm: entry.data && entry.data.sensors ? entry.data.sensors.mq6_lpg_ppm : null,
        severity: entry.data ? entry.data.status : "-",
        match: isMatch,
        status: isMatch ? "MATCH" : "MISMATCH",
        recomputedHash: recomputedHash,
        onChainHash: onChainHash,
      });
    }

    return res.json({
      available: true,
      checked: results.length,
      matchCount: matchCount,
      mismatchCount: mismatchCount,
      results: results.reverse(),
    });
  } catch (e) {
    return res.status(500).json({
      available: false,
      error: "Integrity check failed",
      detail: e.message,
    });
  }
});

app.listen(PORT, () => {
  console.log(`GASWATCH Dashboard running at http://localhost:${PORT}`);
});

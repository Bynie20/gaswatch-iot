const mqtt = require("mqtt");
const { loadAppConfig } = require("./src/contractClient");

const appCfg = loadAppConfig();
const BROKER_URL = process.env.BROKER_URL || appCfg.brokerUrl;
const TOPIC = process.env.MQTT_TOPIC || appCfg.topic;
const INTERVAL_MS = Number(process.env.INTERVAL_MS) || appCfg.publishIntervalMs;
const DEVICES = appCfg.devices || [
  { deviceId: "GW-01", location: "kitchen-main" },
  { deviceId: "GW-02", location: "warung-depan" },
  { deviceId: "GW-03", location: "dapur-kost-lt1" },
  { deviceId: "GW-04", location: "dapur-kantin" },
];

const args = process.argv.slice(2);
const forceLeak = args.includes("--leak");
const forceSafe = args.includes("--safe");
const singleMode = args.includes("--single");

// Realistic kitchen telemetry scenario cycle (MQ-6, MQ-2, KY-026)
const SCENARIO_CYCLE = [
  { mq6_lpg_ppm: 185, mq2_smoke_ppm: 92, ky026_flame: false },   // Normal heartbeat
  { mq6_lpg_ppm: 215, mq2_smoke_ppm: 112, ky026_flame: false },  // Normal cooking
  { mq6_lpg_ppm: 760, mq2_smoke_ppm: 275, ky026_flame: false },  // Warning buildup
  { mq6_lpg_ppm: 1450, mq2_smoke_ppm: 485, ky026_flame: false }, // Critical LPG leak
  { mq6_lpg_ppm: 1520, mq2_smoke_ppm: 640, ky026_flame: true },  // Critical leak + flame
  { mq6_lpg_ppm: 225, mq2_smoke_ppm: 108, ky026_flame: false },  // Recovery / cleared
];

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function jitter(base, spread) {
  return Math.max(0, Math.round(base + (Math.random() * 2 - 1) * spread));
}

function pickDevice() {
  if (singleMode) return DEVICES[0];
  return DEVICES[randInt(0, DEVICES.length - 1)];
}

function buildPayload(seq) {
  const dev = pickDevice();
  let reading;

  if (forceLeak) {
    reading = {
      mq6_lpg_ppm: jitter(1450, 90),
      mq2_smoke_ppm: jitter(490, 45),
      ky026_flame: seq % 2 === 0,
    };
  } else if (forceSafe) {
    reading = {
      mq6_lpg_ppm: jitter(185, 22),
      mq2_smoke_ppm: jitter(95, 16),
      ky026_flame: false,
    };
  } else {
    const step = SCENARIO_CYCLE[(seq - 1) % SCENARIO_CYCLE.length];
    reading = {
      mq6_lpg_ppm: jitter(step.mq6_lpg_ppm, 15),
      mq2_smoke_ppm: jitter(step.mq2_smoke_ppm, 12),
      ky026_flame: step.ky026_flame,
    };
  }

  const isCritical =
    reading.mq6_lpg_ppm >= appCfg.lpgThresholdPpm ||
    reading.mq2_smoke_ppm >= appCfg.smokeThresholdPpm ||
    reading.ky026_flame === true;

  const isWarning =
    !isCritical &&
    (reading.mq6_lpg_ppm >= appCfg.lpgWarningPpm ||
      reading.mq2_smoke_ppm >= appCfg.smokeWarningPpm);

  const status = isCritical ? "CRITICAL" : isWarning ? "WARNING" : "SAFE";

  // Zero PII in MQTT payloads; pseudonymized deviceId only
  return {
    deviceId: dev.deviceId,
    location: dev.location,
    seq: seq,
    timestamp: new Date().toISOString(),
    sensors: reading,
    actuators: {
      buzzer_active: isCritical,
      relay_state: isCritical ? "CUT_OFF" : "ON",
    },
    status: status,
  };
}

const client = mqtt.connect(BROKER_URL, {
  clientId: "gaswatch-sensor-" + Math.random().toString(16).slice(2, 8),
  connectTimeout: 10000,
  reconnectPeriod: 2000,
});

let seq = 0;
let timer = null;

function publishReading() {
  seq += 1;
  const payload = buildPayload(seq);
  const msg = JSON.stringify(payload);

  client.publish(TOPIC, msg, { qos: 1 }, (err) => {
    if (err) {
      console.error("[SENSOR] Publish failed:", err.message);
      return;
    }
    console.log(
      `\n[SENSOR #${payload.seq}] ${payload.deviceId} (${payload.location}) -> ${payload.status}`
    );
    console.log(
      `  LPG (MQ-6): ${payload.sensors.mq6_lpg_ppm} ppm | Smoke (MQ-2): ${payload.sensors.mq2_smoke_ppm} ppm | Flame (KY-026): ${payload.sensors.ky026_flame}`
    );
    console.log(
      `  Buzzer: ${payload.actuators.buzzer_active ? "ACTIVE" : "OFF"} | Relay: ${payload.actuators.relay_state}`
    );
  });
}

client.on("connect", () => {
  const mode = forceLeak ? "FORCE_LEAK" : forceSafe ? "FORCE_SAFE" : "AUTO_CYCLE";
  const devMode = singleMode ? "SINGLE (GW-01)" : `MULTI (${DEVICES.map((d) => d.deviceId).join(", ")})`;
  console.log(`[SENSOR] Connected to MQTT broker: ${BROKER_URL}`);
  console.log(`[SENSOR] Mode: ${mode} | Devices: ${devMode}`);
  console.log(`[SENSOR] Topic: ${TOPIC} | Interval: ${INTERVAL_MS}ms`);

  if (timer) clearInterval(timer);
  publishReading();
  timer = setInterval(publishReading, INTERVAL_MS);
});

client.on("reconnect", () => console.log("[SENSOR] Reconnecting to broker..."));
client.on("error", (err) => console.error("[SENSOR] MQTT error:", err.message));
client.on("close", () => console.log("[SENSOR] Connection closed."));

process.on("SIGINT", () => {
  if (timer) clearInterval(timer);
  client.end(false, () => {
    console.log("\n[SENSOR] Disconnected cleanly.");
    process.exit(0);
  });
});

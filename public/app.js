let provider;
let contract;
let appCfg = {
  devices: [],
  lpgThresholdPpm: 1000,
  lpgWarningPpm: 600,
  smokeThresholdPpm: 400,
  smokeWarningPpm: 250,
};

let lastUpdatedAtMs = null;
const knownDevices = new Set();

const MAX_ROWS = 10;
const MAX_SCAN = 100;
const LIVE_WINDOW_MS = 10000; // Green if < 10s ago, Red otherwise

function escapeHtml(str) {
  return String(str === undefined || str === null ? "" : str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function shortHash(h) {
  if (!h || typeof h !== "string") return "-";
  if (h.length <= 20) return h;
  return h.slice(0, 12) + "..." + h.slice(-8);
}

function showError(msg) {
  const el = document.getElementById("chainError");
  el.style.display = "block";
  el.textContent = msg;
}

function clearError() {
  const el = document.getElementById("chainError");
  el.style.display = "none";
  el.textContent = "";
}

function syncDeviceDropdown(newDeviceId) {
  if (newDeviceId && typeof newDeviceId === "string") {
    knownDevices.add(newDeviceId);
  }
  const select = document.getElementById("deviceFilter");
  const current = select.value;
  const sorted = Array.from(knownDevices).sort();

  const existingValues = new Set(Array.from(select.options).map((o) => o.value));
  for (const dev of sorted) {
    if (!existingValues.has(dev)) {
      const opt = document.createElement("option");
      opt.value = dev;
      opt.textContent = dev;
      select.appendChild(opt);
    }
  }
  select.value = current;
}

function updateLiveIndicator() {
  const dot = document.getElementById("liveDot");
  const txt = document.getElementById("liveText");
  const age = document.getElementById("liveAge");

  if (!lastUpdatedAtMs) {
    dot.classList.remove("live");
    txt.textContent = "WAITING";
    txt.style.color = "#ff5c7a";
    age.textContent = "(no msg yet)";
    return;
  }

  const diffMs = Math.max(0, Date.now() - lastUpdatedAtMs);
  const diffSec = Math.floor(diffMs / 1000);
  age.textContent = `(${diffSec}s ago)`;

  if (diffMs < LIVE_WINDOW_MS) {
    dot.classList.add("live");
    txt.textContent = "LIVE";
    txt.style.color = "#34d399";
  } else {
    dot.classList.remove("live");
    txt.textContent = "STALE";
    txt.style.color = "#ff5c7a";
  }
}

async function copyHashText(fullHash, btnEl) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(fullHash);
    } else {
      const ta = document.createElement("textarea");
      ta.value = fullHash;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    btnEl.textContent = "Copied!";
    btnEl.classList.add("copied");
    setTimeout(() => {
      btnEl.textContent = "Copy";
      btnEl.classList.remove("copied");
    }, 1500);
  } catch (_) {
    btnEl.textContent = "Failed";
    setTimeout(() => {
      btnEl.textContent = "Copy";
    }, 1500);
  }
}

function renderLatestSensor(payload) {
  const filterDev = document.getElementById("deviceFilter").value;
  let item = payload.latest;
  let updatedIso = payload.updatedAt;

  if (filterDev && payload.latestByDevice && payload.latestByDevice[filterDev]) {
    item = payload.latestByDevice[filterDev].data;
    updatedIso = payload.latestByDevice[filterDev].updatedAt;
  }

  lastUpdatedAtMs = payload.updatedAt ? new Date(payload.updatedAt).getTime() : null;
  updateLiveIndicator();

  const statusPill = document.getElementById("latestStatusPill");
  const alertBanner = document.getElementById("alertBanner");
  const updEl = document.getElementById("latestUpdatedAt");

  if (!item) {
    document.getElementById("lpgVal").textContent = "-";
    document.getElementById("smokeVal").textContent = "-";
    document.getElementById("flameVal").textContent = "-";
    document.getElementById("latestDevice").textContent = "-";
    document.getElementById("buzzerPill").textContent = "-";
    document.getElementById("relayPill").textContent = "-";
    statusPill.className = "pill";
    statusPill.textContent = "WAITING";
    alertBanner.style.display = "none";
    updEl.textContent = "-";
    return;
  }

  syncDeviceDropdown(item.deviceId);

  const lpg = item.sensors ? item.sensors.mq6_lpg_ppm : "-";
  const smoke = item.sensors ? item.sensors.mq2_smoke_ppm : "-";
  const flame = item.sensors ? Boolean(item.sensors.ky026_flame) : false;
  const buzzer = item.actuators ? Boolean(item.actuators.buzzer_active) : false;
  const relay = item.actuators ? item.actuators.relay_state : "-";
  const status = item.status || "SAFE";

  const lpgEl = document.getElementById("lpgVal");
  lpgEl.textContent = lpg;
  lpgEl.style.color =
    lpg >= appCfg.lpgThresholdPpm
      ? "#ff5c7a"
      : lpg >= appCfg.lpgWarningPpm
      ? "#fbbf24"
      : "#34d399";

  const smokeEl = document.getElementById("smokeVal");
  smokeEl.textContent = smoke;
  smokeEl.style.color =
    smoke >= appCfg.smokeThresholdPpm
      ? "#ff5c7a"
      : smoke >= appCfg.smokeWarningPpm
      ? "#fbbf24"
      : "#34d399";

  const flameEl = document.getElementById("flameVal");
  flameEl.textContent = flame ? "DETECTED" : "CLEAR";
  flameEl.style.color = flame ? "#ff5c7a" : "#34d399";

  document.getElementById("latestDevice").textContent = `${item.deviceId || "-"} (${item.location || "-"})`;

  const buzzerEl = document.getElementById("buzzerPill");
  buzzerEl.textContent = buzzer ? "ACTIVE" : "OFF";
  buzzerEl.className = buzzer ? "pill critical" : "pill safe";

  const relayEl = document.getElementById("relayPill");
  relayEl.textContent = relay;
  relayEl.className = relay === "CUT_OFF" ? "pill critical" : "pill safe";

  statusPill.textContent = status;
  statusPill.className =
    status === "CRITICAL"
      ? "pill critical"
      : status === "WARNING"
      ? "pill warning"
      : "pill safe";

  updEl.textContent = updatedIso ? new Date(updatedIso).toLocaleString() : "-";

  if (status === "CRITICAL") {
    alertBanner.className = "alert-banner";
    alertBanner.style.display = "block";
    alertBanner.innerHTML =
      `<strong>[MOCK WHATSAPP ALERT — CRITICAL]</strong> Node <b>${escapeHtml(item.deviceId)}</b> (${escapeHtml(item.location)}) ` +
      `detected LPG <b>${escapeHtml(lpg)} ppm</b>, Smoke <b>${escapeHtml(smoke)} ppm</b>, Flame: <b>${flame ? "DETECTED" : "CLEAR"}</b>. ` +
      `Auto-action: Buzzer <b>ON</b> &amp; Power Relay <b>CUT OFF</b>.`;
  } else if (status === "WARNING") {
    alertBanner.className = "alert-banner warning";
    alertBanner.style.display = "block";
    alertBanner.innerHTML =
      `<strong>[MOCK WHATSAPP ALERT — WARNING]</strong> Elevated reading on Node <b>${escapeHtml(item.deviceId)}</b> ` +
      `(${escapeHtml(item.location)}): LPG <b>${escapeHtml(lpg)} ppm</b>, Smoke <b>${escapeHtml(smoke)} ppm</b>. Monitoring closely.`;
  } else {
    alertBanner.style.display = "none";
  }
}

function drawGasChart(history) {
  const canvas = document.getElementById("gasChart");
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(300, Math.floor(rect.width));
  const h = Math.max(150, Math.floor(rect.height));

  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);

  const padL = 48;
  const padR = 16;
  const padT = 18;
  const padB = 26;
  const pw = w - padL - padR;
  const ph = h - padT - padB;

  const maxData = history.reduce((mx, pt) => {
    const a = Number(pt.lpgPpm) || 0;
    const b = Number(pt.smokePpm) || 0;
    return Math.max(mx, a, b);
  }, 0);
  const yMax = Math.max(appCfg.lpgThresholdPpm * 1.25, maxData * 1.15, 1200);

  // Horizontal grid + Y labels
  ctx.strokeStyle = "rgba(30, 78, 156, 0.35)";
  ctx.fillStyle = "#8ea7cc";
  ctx.font = "11px system-ui, Arial";
  ctx.lineWidth = 1;

  for (let i = 0; i <= 4; i++) {
    const val = Math.round((yMax / 4) * i);
    const y = padT + ph - (val / yMax) * ph;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + pw, y);
    ctx.stroke();
    ctx.textAlign = "right";
    ctx.fillText(String(val), padL - 6, y + 4);
  }

  // LPG critical threshold dashed line
  const threshY = padT + ph - (appCfg.lpgThresholdPpm / yMax) * ph;
  ctx.save();
  ctx.strokeStyle = "#ff5c7a";
  ctx.setLineDash([6, 4]);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(padL, threshY);
  ctx.lineTo(padL + pw, threshY);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = "#ff8fa3";
  ctx.textAlign = "left";
  ctx.fillText(`Threshold ${appCfg.lpgThresholdPpm} ppm`, padL + 6, Math.max(12, threshY - 5));

  if (!history || history.length === 0) {
    ctx.fillStyle = "#8ea7cc";
    ctx.textAlign = "center";
    ctx.font = "12px system-ui, Arial";
    ctx.fillText("Waiting for MQTT sensor readings...", padL + pw / 2, padT + ph / 2);
    return;
  }

  const xStep = history.length > 1 ? pw / (history.length - 1) : 0;

  function plotSeries(key, color, fillRgba) {
    ctx.beginPath();
    history.forEach((pt, idx) => {
      const val = Math.max(0, Number(pt[key]) || 0);
      const x = history.length === 1 ? padL + pw / 2 : padL + idx * xStep;
      const y = padT + ph - (val / yMax) * ph;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    if (fillRgba && history.length > 1) {
      ctx.lineTo(padL + (history.length - 1) * xStep, padT + ph);
      ctx.lineTo(padL, padT + ph);
      ctx.closePath();
      ctx.fillStyle = fillRgba;
      ctx.fill();
    }

    history.forEach((pt, idx) => {
      const val = Math.max(0, Number(pt[key]) || 0);
      const x = history.length === 1 ? padL + pw / 2 : padL + idx * xStep;
      const y = padT + ph - (val / yMax) * ph;
      ctx.beginPath();
      ctx.arc(x, y, 2.8, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    });
  }

  plotSeries("lpgPpm", "#00d4ff", "rgba(0, 212, 255, 0.14)");
  plotSeries("smokePpm", "#fbbf24", null);

  // X axis labels (first, middle, last)
  ctx.fillStyle = "#8ea7cc";
  ctx.font = "10.5px system-ui, Arial";
  const indices = history.length === 1 ? [0] : [0, Math.floor((history.length - 1) / 2), history.length - 1];
  const seen = new Set();
  indices.forEach((idx) => {
    if (seen.has(idx)) return;
    seen.add(idx);
    const x = history.length === 1 ? padL + pw / 2 : padL + idx * xStep;
    const t = new Date(history[idx].timestamp).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    ctx.textAlign = idx === 0 ? "left" : idx === history.length - 1 ? "right" : "center";
    ctx.fillText(t, x, h - 7);
  });
}

async function runIntegrityCheck() {
  const box = document.getElementById("verifyBox");
  box.style.display = "block";
  box.textContent = "Verifying offchain/logs.json against immutable blockchain hashes...";

  try {
    const res = await fetch("/integrity-check").then((r) => r.json());
    if (!res.available) {
      box.textContent = res.message || res.error || "Verification unavailable.";
      return;
    }

    const summaryClass = res.mismatchCount > 0 ? "bad-txt" : "ok-txt";
    const headline =
      res.mismatchCount > 0
        ? `TAMPERING DETECTED: ${res.mismatchCount} mismatch / ${res.checked} checked`
        : `ALL AUTHENTIC: ${res.matchCount} / ${res.checked} off-chain records match on-chain SHA-256 hashes`;

    let html = `<div class="${summaryClass}">${escapeHtml(headline)}</div>`;
    html += `<ul class="verify-list">`;
    for (const r of res.results) {
      const cls = r.match ? "ok-txt" : "bad-txt";
      html +=
        `<li><span class="${cls}">[${escapeHtml(r.status)}]</span> ` +
        `Record #${escapeHtml(r.recordIndex)} | ${escapeHtml(r.deviceId)} ` +
        (r.lpgPpm !== null && r.lpgPpm !== undefined ? `| LPG ${escapeHtml(r.lpgPpm)} ppm ` : "") +
        (r.note ? `| ${escapeHtml(r.note)}` : "") +
        `</li>`;
    }
    html += `</ul>`;
    box.innerHTML = html;
  } catch (err) {
    box.textContent = "Error running integrity check: " + err.message;
  }
}

async function refresh() {
  const filterDev = document.getElementById("deviceFilter").value;

  // 1) Fetch MQTT latest sensor & mini-chart history (works even if Hardhat temporarily paused)
  try {
    const latestPayload = await fetch("/latest-sensor").then((r) => r.json());
    renderLatestSensor(latestPayload);

    const histUrl = filterDev
      ? `/sensor-history?limit=20&deviceId=${encodeURIComponent(filterDev)}`
      : "/sensor-history?limit=20";
    const histPayload = await fetch(histUrl).then((r) => r.json());
    drawGasChart(histPayload.history || []);
  } catch (err) {
    console.error("Sensor fetch error:", err);
  }

  // 2) Fetch Hardhat blockchain status & records via local /rpc proxy
  try {
    if (!provider || !contract) {
      return;
    }
    clearError();

    const block = await provider.getBlockNumber();
    document.getElementById("block").innerText = block;

    const countBN = await contract.getCount();
    const count = countBN.toNumber();
    document.getElementById("count").innerText = count;

    const tbody = document.getElementById("records");
    tbody.innerHTML = "";

    if (count === 0) {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td colspan="4" class="muted">No on-chain records yet. Run processor.js and sensor.js.</td>`;
      tbody.appendChild(tr);
      return;
    }

    const floorIdx = Math.max(0, count - MAX_SCAN);
    let shown = 0;

    for (let i = count - 1; i >= floorIdx && shown < MAX_ROWS; i--) {
      const rec = await contract.getRecord(i);
      const deviceId = rec[0];
      const dataHash = rec[1];
      const ts = rec[2].toNumber();

      syncDeviceDropdown(deviceId);

      if (filterDev && deviceId !== filterDev) {
        continue;
      }

      shown += 1;
      const tr = document.createElement("tr");

      const tdIdx = document.createElement("td");
      tdIdx.textContent = String(i);

      const tdDev = document.createElement("td");
      const pill = document.createElement("span");
      pill.className = "pill";
      pill.textContent = deviceId;
      tdDev.appendChild(pill);

      const tdHash = document.createElement("td");
      tdHash.className = "hash";
      tdHash.title = dataHash;
      const hashSpan = document.createElement("span");
      hashSpan.textContent = shortHash(dataHash);
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "copy-btn";
      copyBtn.textContent = "Copy";
      copyBtn.addEventListener("click", () => copyHashText(dataHash, copyBtn));
      tdHash.appendChild(hashSpan);
      tdHash.appendChild(copyBtn);

      const tdTs = document.createElement("td");
      tdTs.textContent = new Date(ts * 1000).toLocaleString();

      tr.appendChild(tdIdx);
      tr.appendChild(tdDev);
      tr.appendChild(tdHash);
      tr.appendChild(tdTs);
      tbody.appendChild(tr);
    }

    if (shown === 0) {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td colspan="4" class="muted">No records found for ${escapeHtml(filterDev)} in the latest ${MAX_SCAN} entries.</td>`;
      tbody.appendChild(tr);
    }
  } catch (err) {
    console.error("Refresh error:", err);
    showError(
      "Failed to read from local blockchain. Make sure Hardhat node is running and config/contractInfo.json has the latest deployed address."
    );
  }
}

async function init() {
  try {
    const cfg = await fetch("/app-config.json").then((r) => r.json());
    appCfg = Object.assign(appCfg, cfg);
    if (Array.isArray(appCfg.devices)) {
      appCfg.devices.forEach((d) => syncDeviceDropdown(d.deviceId));
    }
    document.getElementById("lpgSub").innerHTML = `ppm &bull; crit &ge; ${escapeHtml(appCfg.lpgThresholdPpm)}`;
    document.getElementById("smokeSub").innerHTML = `ppm &bull; crit &ge; ${escapeHtml(appCfg.smokeThresholdPpm)}`;
  } catch (_) {
    // keep defaults
  }

  document.getElementById("shownN").textContent = String(MAX_ROWS);
  document.getElementById("deviceFilter").addEventListener("change", refresh);
  document.getElementById("verifyBtn").addEventListener("click", runIntegrityCheck);
  window.addEventListener("resize", refresh);

  try {
    const info = await fetch("/contract-ui.json").then((r) => r.json());
    if (info.error) {
      showError("Failed to load contract info: " + info.error);
    } else {
      document.getElementById("contractAddr").textContent = info.address;
      provider = new ethers.providers.JsonRpcProvider("/rpc");
      contract = new ethers.Contract(info.address, info.abi, provider);
    }
  } catch (err) {
    showError("Failed to load /contract-ui.json: " + err.message);
  }

  await refresh();
  setInterval(refresh, 3000);
  setInterval(updateLiveIndicator, 1000);
}

init();

/*
 * GASWATCH - Optional ESP32 Hardware / Wokwi Firmware Mockup
 * Aligns with sensor.js MQTT JSON payload & topic.
 * NOTE: For real production deployment, replace plaintext WiFiClient (port 1883)
 *       with WiFiClientSecure (MQTTS TLS port 8883) and device certificates.
 */

#include <WiFi.h>
#include <PubSubClient.h>

const char* WIFI_SSID  = "YOUR_WIFI_SSID";
const char* WIFI_PASS  = "YOUR_WIFI_PASSWORD";
const char* MQTT_HOST  = "broker.hivemq.com";
const int   MQTT_PORT  = 1883; // Use 8883 + WiFiClientSecure in production
const char* MQTT_TOPIC = "gaswatch/group1-2802430884/telemetry";
const char* DEVICE_ID  = "GW-01";
const char* LOCATION   = "kitchen-main";

const int PIN_MQ6_AO   = 34; // Analog input (LPG)
const int PIN_MQ2_AO   = 35; // Analog input (Smoke)
const int PIN_KY026_DO = 27; // Digital input (IR Flame, active LOW on most modules)
const int PIN_BUZZER   = 25; // Active buzzer output
const int PIN_RELAY    = 26; // 5V 1-Ch relay module (verify HIGH/LOW trigger jumper)

const int LPG_WARN_PPM   = 600;
const int LPG_CRIT_PPM   = 1000;
const int SMOKE_WARN_PPM = 250;
const int SMOKE_CRIT_PPM = 400;

WiFiClient wifiClient;
PubSubClient mqttClient(wifiClient);

unsigned long lastPublishMs = 0;
unsigned long seqCounter = 0;
const unsigned long PUBLISH_INTERVAL_MS = 5000;

int adcToApproxPpm(int adcVal, int maxPpm) {
  // Linear mockup mapping for prototype testing ONLY.
  return map(adcVal, 0, 4095, 0, maxPpm);
}

void connectWiFi() {
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.print("Connecting Wi-Fi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println(" connected!");
}

void connectMQTT() {
  while (!mqttClient.connected()) {
    String clientId = "gaswatch-esp32-" + String(random(0xffff), HEX);
    if (mqttClient.connect(clientId.c_str())) {
      Serial.println("MQTT connected!");
    } else {
      Serial.print("MQTT failed rc=");
      Serial.print(mqttClient.state());
      delay(2000);
    }
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_KY026_DO, INPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_RELAY, OUTPUT);

  digitalWrite(PIN_BUZZER, LOW);
  digitalWrite(PIN_RELAY, LOW);

  connectWiFi();
  mqttClient.setServer(MQTT_HOST, MQTT_PORT);
}

void loop() {
  if (!mqttClient.connected()) {
    connectMQTT();
  }
  mqttClient.loop();

  if (millis() - lastPublishMs >= PUBLISH_INTERVAL_MS) {
    lastPublishMs = millis();
    seqCounter++;

    int lpgPpm = adcToApproxPpm(analogRead(PIN_MQ6_AO), 2000);
    int smokePpm = adcToApproxPpm(analogRead(PIN_MQ2_AO), 1000);
    bool flameDetected = (digitalRead(PIN_KY026_DO) == LOW);

    bool isCritical = (lpgPpm >= LPG_CRIT_PPM || smokePpm >= SMOKE_CRIT_PPM || flameDetected);
    bool isWarning  = (!isCritical && (lpgPpm >= LPG_WARN_PPM || smokePpm >= SMOKE_WARN_PPM));
    const char* status = isCritical ? "CRITICAL" : (isWarning ? "WARNING" : "SAFE");

    digitalWrite(PIN_BUZZER, isCritical ? HIGH : LOW);
    digitalWrite(PIN_RELAY,  isCritical ? HIGH : LOW);

    char payload[320];
    snprintf(
      payload, sizeof(payload),
      "{\"deviceId\":\"%s\",\"location\":\"%s\",\"seq\":%lu,\"timestamp\":\"esp32-uptime-%lus\",\"sensors\":{\"mq6_lpg_ppm\":%d,\"mq2_smoke_ppm\":%d,\"ky026_flame\":%s},\"actuators\":{\"buzzer_active\":%s,\"relay_state\":\"%s\"},\"status\":\"%s\"}",
      DEVICE_ID,
      LOCATION,
      seqCounter,
      millis() / 1000,
      lpgPpm,
      smokePpm,
      flameDetected ? "true" : "false",
      isCritical ? "true" : "false",
      isCritical ? "CUT_OFF" : "ON",
      status
    );

    mqttClient.publish(MQTT_TOPIC, payload);
    Serial.println(payload);
  }
}

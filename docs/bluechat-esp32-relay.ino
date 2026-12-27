/* BlueChat ESP32 BLE Mesh Relay Hub (NimBLE-Arduino)
 *
 * Flash onto any ESP32 / ESP32-S3 / ESP32-C3 board (Arduino IDE or PlatformIO
 * with NimBLE-Arduino >= 1.4). Advertises the pinned BlueChat Mesh GATT Service
 * and accepts multiple simultaneous phone connections from the BlueChat PWA
 * (https://altradits.com/bluechat/).
 *
 * How it works:
 * - Phones connect as Web Bluetooth Central clients.
 * - Whenever a phone writes a binary 0xBC mesh frame to RX, this ESP32 relays
 *   that frame via TX notifications to every OTHER connected phone (split
 *   horizon: never echoed back to the sender connection).
 * - All message payloads are sealed end-to-end with X25519 + AES-256-GCM and
 *   signed with Ed25519 on the phones. This ESP32 never holds keys and never
 *   sees plaintext.
 */

#include <NimBLEDevice.h>

static const char* DEVICE_NAME        = "BlueChat-Relay";
static const char* SERVICE_UUID       = "bc000001-54a7-4b10-9c2a-a172ad175001";
static const char* TX_CHAR_UUID       = "bc000002-54a7-4b10-9c2a-a172ad175001"; // Notify -> phones
static const char* RX_CHAR_UUID       = "bc000003-54a7-4b10-9c2a-a172ad175001"; // Write  <- phones
static const uint8_t WIRE_MAGIC       = 0xBC;
static const uint8_t WIRE_VERSION     = 0x01;
static const size_t  WIRE_HEADER_SIZE = 12;

NimBLEServer*         gServer = nullptr;
NimBLECharacteristic* gTxChar = nullptr;

class RelayServerCallbacks : public NimBLEServerCallbacks {
  void onConnect(NimBLEServer* server, ble_gap_conn_desc* desc) override {
    Serial.printf("BlueChat phone connected: handle=%u (total=%u)\n",
                  desc->conn_handle, server->getConnectedCount());
    // Keep advertising while slots remain so additional phones can join the mesh.
    if (server->getConnectedCount() < CONFIG_BT_NIMBLE_MAX_CONNECTIONS) {
      NimBLEDevice::startAdvertising();
    }
  }

  void onDisconnect(NimBLEServer* server, ble_gap_conn_desc* desc) override {
    Serial.printf("BlueChat phone disconnected: handle=%u (total=%u)\n",
                  desc->conn_handle, server->getConnectedCount());
    NimBLEDevice::startAdvertising();
  }
};

class RelayRxCallbacks : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic* chr, ble_gap_conn_desc* desc) override {
    std::string val = chr->getValue();
    if (val.size() < WIRE_HEADER_SIZE) return;
    if ((uint8_t)val[0] != WIRE_MAGIC || (uint8_t)val[1] != WIRE_VERSION) return;

    const uint16_t senderHandle = desc ? desc->conn_handle : 0xFFFF;
    std::vector<uint16_t> peers = gServer->getPeerDevices();
    for (uint16_t handle : peers) {
      if (handle == senderHandle) continue; // split horizon
      gTxChar->notify((const uint8_t*)val.data(), val.size(), handle);
    }
  }
};

void setup() {
  Serial.begin(115200);
  NimBLEDevice::init(DEVICE_NAME);
  NimBLEDevice::setMTU(185); // negotiated down automatically for BLE 4.0 phones
  NimBLEDevice::setPower(ESP_PWR_LVL_P9);

  gServer = NimBLEDevice::createServer();
  gServer->setCallbacks(new RelayServerCallbacks());

  NimBLEService* service = gServer->createService(SERVICE_UUID);
  gTxChar = service->createCharacteristic(TX_CHAR_UUID, NIMBLE_PROPERTY::NOTIFY);
  NimBLECharacteristic* rxChar = service->createCharacteristic(
    RX_CHAR_UUID,
    NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_NR
  );
  rxChar->setCallbacks(new RelayRxCallbacks());
  service->start();

  NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
  adv->addServiceUUID(SERVICE_UUID);
  adv->setScanResponse(true);
  adv->start();

  Serial.println("BlueChat ESP32 BLE Mesh Relay advertising...");
}

void loop() {
  delay(1000);
}

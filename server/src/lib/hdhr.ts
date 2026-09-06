import os from "node:os";
import crypto from "node:crypto";

// A stable pseudo device ID derived from machine hostname so it survives restarts
// but is unique per install. HDHomeRun devices use an 8-char hex ID.
export const DEVICE_ID = crypto.createHash("md5").update(os.hostname() + "channel-hub").digest("hex").slice(0, 8).toUpperCase();
export const FRIENDLY_NAME = "Channel-Hub";

export function localIp(): string {
  const nets = os.networkInterfaces();
  for (const iface of Object.values(nets)) {
    for (const addr of iface ?? []) {
      if (addr.family === "IPv4" && !addr.internal) return addr.address;
    }
  }
  return "127.0.0.1";
}

export function baseUrl(req: { protocol: string; get(name: string): string | undefined }): string {
  return process.env.PUBLIC_URL ?? `${req.protocol}://${req.get("host")}`;
}

export function discoverPayload(base: string) {
  return {
    FriendlyName: FRIENDLY_NAME,
    Manufacturer: "Channel-Hub",
    ModelNumber: "CH-1",
    FirmwareName: "channelhub_hdhomerun",
    FirmwareVersion: "1.0",
    DeviceID: DEVICE_ID,
    DeviceAuth: "channelhub",
    BaseURL: base,
    LineupURL: `${base}/lineup.json`,
    TunerCount: 4,
  };
}

export function deviceXml(base: string): string {
  return `<?xml version="1.0"?>
<root xmlns="urn:schemas-upnp-org:device-1-0">
  <specVersion><major>1</major><minor>0</minor></specVersion>
  <URLBase>${base}</URLBase>
  <device>
    <deviceType>urn:schemas-upnp-org:device:MediaServer:1</deviceType>
    <friendlyName>${FRIENDLY_NAME}</friendlyName>
    <manufacturer>Channel-Hub</manufacturer>
    <modelName>CH-1</modelName>
    <modelNumber>CH-1</modelNumber>
    <serialNumber>${DEVICE_ID}</serialNumber>
    <UDN>uuid:${DEVICE_ID}</UDN>
  </device>
</root>`;
}

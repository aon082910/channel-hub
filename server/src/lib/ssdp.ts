import dgram from "node:dgram";
import { DEVICE_ID, localIp } from "./hdhr.js";

const SSDP_MULTICAST = "239.255.255.250";
const SSDP_PORT = 1900;

/**
 * Minimal SSDP responder so Plex (and other HDHomeRun-aware clients) can auto-discover
 * Channel-Hub as a tuner via M-SEARCH, without requiring the user to manually add an M3U.
 * Not required for playback — /lineup.json + /stream/:id work regardless.
 */
export function startSsdpResponder(httpPort: number): void {
  const socket = dgram.createSocket({ type: "udp4", reuseAddr: true });

  socket.on("error", (err) => {
    console.warn("SSDP responder error (HDHomeRun auto-discovery disabled):", err.message);
  });

  socket.on("message", (msg, rinfo) => {
    const text = msg.toString();
    if (!text.startsWith("M-SEARCH")) return;
    if (!/ssdp:discover/i.test(text)) return;
    if (!/urn:schemas-upnp-org:device:MediaServer:1|ssdp:all|upnp:rootdevice/i.test(text)) return;

    const base = process.env.PUBLIC_URL ?? `http://${localIp()}:${httpPort}`;
    const response = [
      "HTTP/1.1 200 OK",
      "CACHE-CONTROL: max-age=1800",
      "EXT:",
      `LOCATION: ${base}/device.xml`,
      "SERVER: Channel-Hub/1.0 UPnP/1.0",
      "ST: urn:schemas-upnp-org:device:MediaServer:1",
      `USN: uuid:${DEVICE_ID}::urn:schemas-upnp-org:device:MediaServer:1`,
      "",
      "",
    ].join("\r\n");

    socket.send(response, rinfo.port, rinfo.address, (err) => {
      if (err) console.warn("SSDP response send failed:", err.message);
    });
  });

  socket.bind(SSDP_PORT, () => {
    try {
      socket.addMembership(SSDP_MULTICAST);
      console.log("SSDP responder listening for HDHomeRun discovery on", SSDP_PORT);
    } catch (err) {
      console.warn("SSDP multicast join failed (discovery may not work across subnets):", (err as Error).message);
    }
  });
}

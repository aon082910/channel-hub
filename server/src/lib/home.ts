import net from "node:net";
import type { IncomingMessage } from "node:http";

/** Addresses that count as the home network: private, loopback, link-local and carrier-grade NAT (Tailscale). */
const home = new net.BlockList();
for (const [address, bits] of [["127.0.0.0", 8], ["10.0.0.0", 8], ["172.16.0.0", 12], ["192.168.0.0", 16], ["169.254.0.0", 16], ["100.64.0.0", 10]] as const) {
  home.addSubnet(address, bits, "ipv4");
}
home.addAddress("::1", "ipv6");
home.addSubnet("fc00::", 7, "ipv6");
home.addSubnet("fe80::", 10, "ipv6");

// HOME_NETWORKS adds more, for example the public IPv6 prefix of a home connection.
for (const entry of (process.env.HOME_NETWORKS ?? "").split(",").map((e) => e.trim()).filter(Boolean)) {
  const [address, bits] = entry.split("/");
  const family = net.isIP(address);
  const prefix = bits === undefined ? (family === 4 ? 32 : 128) : /^\d+$/.test(bits) ? Number(bits) : NaN;
  if (family && prefix <= (family === 4 ? 32 : 128)) home.addSubnet(address, prefix, family === 4 ? "ipv4" : "ipv6");
  else console.warn(`HOME_NETWORKS: ignored "${entry}", it is not an address or a network like 192.168.0.0/16`);
}

function isHomeAddress(value: string): boolean {
  let address = value.trim().replace(/^::ffff:(?=\d+\.)/i, "");
  // "192.168.1.7:51000" and "[fd00::5]:51000", as some proxies write it.
  address = address.replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, "$1").replace(/^\[([^\]]*)\](?::\d+)?$/, "$1").replace(/%.*$/, "");
  const family = net.isIP(address);
  return family !== 0 && home.check(address, family === 4 ? "ipv4" : "ipv6");
}

/**
 * True when the request comes from the home network. Behind a proxy or tunnel the connection itself always looks local, so
 * every address the proxy names has to be a home address too. A visitor can add a made-up home address to that list,
 * but cannot remove the real one the proxy adds.
 */
export function isFromHome(req: IncomingMessage): boolean {
  if (req.headers.forwarded) return false; // the rarely used standard header is not read; its visitors need the token
  const named = [req.headers["x-forwarded-for"], req.headers["x-real-ip"], req.headers["cf-connecting-ip"]].flat().filter((v) => v !== undefined);
  return [req.socket.remoteAddress ?? "", ...named.flatMap((v) => v.split(","))].every(isHomeAddress);
}

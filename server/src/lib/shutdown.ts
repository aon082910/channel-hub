import type { Server } from "node:http";
import { db } from "../db.js";
import { stopAllHls } from "./hls.js";
import { stopAllRecordings } from "./recording.js";

const RECORDING_GRACE_MS = 4000;
const REQUEST_GRACE_MS = 1000;

// `docker stop` sends SIGTERM. Node as process 1 ignores it without a handler, so Docker waited and then killed
// the server, in the middle of a recording if there was one. Recordings are ended first, because they read
// their picture from this server. Live streams never end by themselves, so open requests get only a moment.
export function stopOnSignal(server: Server): void {
  let stopping = false;
  const stop = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`Channel-Hub: ${signal} received, stopping`);
    const closed = new Promise<void>((resolve) => server.close(() => resolve()));
    await stopAllRecordings(RECORDING_GRACE_MS);
    stopAllHls();
    setTimeout(() => server.closeAllConnections(), REQUEST_GRACE_MS);
    await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, REQUEST_GRACE_MS + 1000))]);
    try {
      db.close();
    } catch (err) {
      console.error("Channel-Hub: could not close the database:", err);
    }
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

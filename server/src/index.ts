import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import "./db.js";
import { mediaSourcesRouter } from "./routes/mediaSources.js";
import { channelsRouter } from "./routes/channels.js";
import { daypartsRouter } from "./routes/dayparts.js";
import { guideRouter } from "./routes/guide.js";
import { guideGridRouter } from "./routes/guideGrid.js";
import { configRouter } from "./routes/config.js";
import { catalogRouter } from "./routes/catalog.js";
import { healthRouter } from "./routes/health.js";
import { recordingsRouter } from "./routes/recordings.js";
import { profilesRouter } from "./routes/profiles.js";
import { archiveRouter } from "./routes/archive.js";
import { startSsdpResponder } from "./lib/ssdp.js";
import { dashboardAuth, authEnabled } from "./lib/auth.js";
import { initScanSchedules } from "./lib/scanScheduler.js";
import { scrubStoredTokens } from "./lib/streamUrl.js";
import { failUnfinishedRecordings } from "./lib/recording.js";
import { stopOnSignal } from "./lib/shutdown.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.use(express.json({ limit: "25mb" }));

// IPTV/HDHomeRun-facing routes are handled here, before dashboardAuth, so players and Plex
// never hit a Basic Auth prompt they can't answer. Per-endpoint STREAM_TOKEN checks (see
// lib/auth.ts) are applied inside guideRouter itself for the actual media endpoints.
// Only they allow other websites (CORS, in guide.ts): the dashboard API hands out tokens.
app.use("/", guideRouter);

// Everything below is the operator-facing dashboard + API, gated by ADMIN_USER/ADMIN_PASSWORD
// when set. Profiles are an in-app convenience lock for household members sharing an already
// -authenticated session (see profiles.ts) — they are not a substitute for this gate.
app.use(dashboardAuth);

app.use("/api/media-sources", mediaSourcesRouter);
app.use("/api/channels", channelsRouter);
app.use("/api/channels/:channelId/dayparts", daypartsRouter);
app.use("/api/guide/grid", guideGridRouter);
app.use("/api/config", configRouter);
app.use("/api/catalog", catalogRouter);
app.use("/api/health", healthRouter);
app.use("/api/recordings", recordingsRouter);
app.use("/api/profiles", profilesRouter);
app.use("/api/archive", archiveRouter);

const webDist = path.join(__dirname, "..", "public");
app.use(express.static(webDist));
app.get("*", (_req, res) => {
  res.sendFile(path.join(webDist, "index.html"));
});

failUnfinishedRecordings(); // before listening, so that it can never meet a new recording

const port = Number(process.env.PORT ?? 8085);
const server = app.listen(port, () => {
  console.log(`Channel-Hub listening on port ${port}`);
  if (authEnabled) console.log("Dashboard/API protected with Basic Auth (ADMIN_USER set).");
});
stopOnSignal(server);

if (process.env.DISABLE_SSDP !== "true") {
  startSsdpResponder(port);
}

scrubStoredTokens();
initScanSchedules();

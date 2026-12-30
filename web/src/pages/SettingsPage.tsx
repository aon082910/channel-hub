import { useRef, useState } from "react";
import { api } from "../api/client.js";

export default function SettingsPage() {
  const [status, setStatus] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  const exportConfig = async () => {
    const data = await api.exportConfig();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "channel-hub-config.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const importConfig = async () => {
    const file = fileInput.current?.files?.[0];
    if (!file) return;
    setStatus("Importing...");
    try {
      const text = await file.text();
      await api.importConfig(JSON.parse(text));
      setStatus("Import complete. Reloading...");
      setTimeout(() => window.location.reload(), 1000);
    } catch (err) {
      setStatus(`Import failed: ${(err as Error).message}`);
    }
  };

  return (
    <div>
      <div className="card">
        <h2>Backup &amp; Config Sharing</h2>
        <p style={{ color: "var(--muted)" }}>
          Self-hosted and open — no license server, nothing phones home. Export your whole setup (sources,
          channels, dayparts, catalog) as plain JSON: use it as a backup, or hand the file to someone else
          running Channel-Hub as a ready-made "channel pack". Import fully replaces the current database.
        </p>
        <div className="row">
          <button onClick={exportConfig}>Export Config</button>
          <input ref={fileInput} type="file" accept="application/json" />
          <button className="secondary" onClick={importConfig}>Import Config</button>
        </div>
        {status && <p>{status}</p>}
      </div>

      <div className="card">
        <h2>Hardware Transcoding</h2>
        <p style={{ color: "var(--muted)" }}>
          Set the <code>HW_ENCODER</code> environment variable on the container to <code>nvenc</code>,{" "}
          <code>vaapi</code>, <code>qsv</code>, or <code>videotoolbox</code>. Leave unset for software
          encoding (libx264).
        </p>
      </div>

      <div className="card">
        <h2>Security</h2>
        <ul style={{ color: "var(--muted)" }}>
          <li>
            <strong>Dashboard login:</strong> set <code>ADMIN_USER</code> and{" "}
            <code>ADMIN_PASSWORD</code> on the container to require Basic Auth for this dashboard
            and its API. Left unset, anyone who can reach the port can manage sources and channels
            — fine on a trusted LAN, not fine behind a public reverse proxy.
          </li>
          <li>
            <strong>Stream links:</strong> set <code>STREAM_TOKEN</code> to require a shared secret
            on <code>/stream</code>, <code>/hls</code>, and lineup URLs. Generated M3U/HDHomeRun
            lineup links embed it automatically, so configured players keep working without any
            extra setup on their end. Players outside your home network always need it: give them{" "}
            <code>/playlist.m3u?token=...</code>.
          </li>
          <li>
            <strong>Stored credentials:</strong> Plex/Jellyfin/Emby tokens are encrypted at rest
            (AES-256-GCM) using a key auto-generated on first run and stored as{" "}
            <code>secret.key</code> next to the database. Set <code>ENCRYPTION_KEY</code> (32
            bytes, base64) yourself if you'd rather manage that key.
          </li>
        </ul>
      </div>
    </div>
  );
}

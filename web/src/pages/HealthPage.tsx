import { useEffect, useState } from "react";
import { api, HealthReport } from "../api/client.js";

function formatUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${h}h ${m}m ${s}s`;
}

function formatWhen(ms: number | null): string {
  if (!ms) return "never";
  return new Date(ms).toLocaleString();
}

export default function HealthPage() {
  const [report, setReport] = useState<HealthReport | null>(null);

  useEffect(() => {
    const load = () => api.health().then(setReport);
    load();
    const interval = setInterval(load, 10000);
    return () => clearInterval(interval);
  }, []);

  if (!report) return <div className="card">Loading health...</div>;

  return (
    <div>
      <div className="card">
        <h2>Server</h2>
        <p>Uptime: {formatUptime(report.uptimeSeconds)}</p>
        <p>
          FFmpeg: {report.ffmpegAvailable ? <span className="ok">available</span> : <span className="bad">NOT FOUND — streaming will fail</span>}
        </p>
      </div>

      <div className="card">
        <h2>Sources</h2>
        <div className="table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Type</th><th>Auto-rescan</th><th>Last scanned</th></tr></thead>
          <tbody>
            {report.sources.map((s) => (
              <tr key={s.id}>
                <td>{s.name}</td>
                <td>{s.type}</td>
                <td>{s.scanScheduled ? <code>{s.scan_cron}</code> : "manual only"}</td>
                <td>{formatWhen(s.last_scanned_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      <div className="card">
        <h2>Channels</h2>
        <div className="table-wrap">
        <table>
          <thead><tr><th>#</th><th>Name</th><th>Active viewers</th><th>HLS publisher</th></tr></thead>
          <tbody>
            {report.channels.map((c) => (
              <tr key={c.id}>
                <td>{c.number}</td>
                <td>{c.name}</td>
                <td>{c.activeViewers}</td>
                <td>{c.hlsPublisherActive ? <span className="ok">running</span> : "idle"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}

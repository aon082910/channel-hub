import { useEffect, useState } from "react";
import { api, Channel, Recording } from "../api/client.js";

export default function RecordingsPage() {
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [selectedChannel, setSelectedChannel] = useState("");
  const [minutes, setMinutes] = useState(30);

  const load = () => api.listRecordings().then(setRecordings);
  useEffect(() => {
    load();
    api.listChannels().then(setChannels);
    const interval = setInterval(load, 5000);
    return () => clearInterval(interval);
  }, []);

  const record = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedChannel) return;
    await api.startRecording(selectedChannel, minutes);
    load();
  };

  return (
    <div>
      <div className="card">
        <h2>Record a Channel</h2>
        <form className="row" onSubmit={record}>
          <label>
            Channel
            <select value={selectedChannel} onChange={(e) => setSelectedChannel(e.target.value)} required>
              <option value="">Select...</option>
              {channels.map((c) => (
                <option key={c.id} value={c.id}>{c.number} — {c.name}</option>
              ))}
            </select>
          </label>
          <label>
            Duration (minutes)
            <input type="number" min={1} max={360} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} />
          </label>
          <button type="submit">Start Recording</button>
        </form>
        <p style={{ color: "var(--muted)", fontSize: "0.85rem" }}>
          Records whatever airs on the channel starting now, by capturing its own live stream —
          respects the same schedule everyone else watching sees.
        </p>
      </div>

      <div className="card">
        <h2>Recordings</h2>
        <div className="table-wrap">
        <table>
          <thead><tr><th>Title</th><th>Started</th><th>Duration</th><th>Status</th><th /></tr></thead>
          <tbody>
            {recordings.map((r) => (
              <tr key={r.id}>
                <td>{r.title}</td>
                <td>{new Date(r.started_at).toLocaleString()}</td>
                <td>{Math.round(r.duration_ms / 60000)} min</td>
                <td className={r.status === "failed" ? "bad" : r.status === "recording" ? "ok" : ""}>{r.status}</td>
                <td className="actions">
                  {r.status === "complete" && (
                    <a className="button secondary" href={api.recordingFileUrl(r.id)}>Download</a>
                  )}
                  <button className="danger" onClick={() => api.deleteRecording(r.id).then(load)}>Delete</button>
                </td>
              </tr>
            ))}
            {recordings.length === 0 && <tr><td colSpan={5} style={{ color: "var(--muted)" }}>No recordings yet.</td></tr>}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}

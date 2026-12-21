import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api, Channel, ChannelDaypart } from "../api/client.js";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function minutesToHHMM(min: number): string {
  const h = Math.floor(min / 60) % 24;
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export default function ChannelDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [channel, setChannel] = useState<Channel | null>(null);
  const [dayparts, setDayparts] = useState<ChannelDaypart[]>([]);
  const [now, setNow] = useState<{ item: { title: string }; offsetMs: number } | null>(null);
  const [upcoming, setUpcoming] = useState<{ title: string; startMs: number }[]>([]);

  const [days, setDays] = useState<Set<number>>(new Set([0, 1, 2, 3, 4, 5, 6]));
  const [form, setForm] = useState({ name: "", start: "06:00", end: "09:00", priority: 10 });

  const load = () => {
    if (!id) return;
    api.listChannels().then((all) => setChannel(all.find((c) => c.id === id) ?? null));
    api.listDayparts(id).then(setDayparts);
    api.channelNow(id).then((res) => {
      setNow(res.now as any);
      setUpcoming((res.upcoming as any[]).map((u) => ({ title: u.title, startMs: u.startMs })));
    });
  };

  useEffect(() => { load(); }, [id]);

  const toggleDay = (d: number) => {
    setDays((prev) => {
      const next = new Set(prev);
      next.has(d) ? next.delete(d) : next.add(d);
      return next;
    });
  };

  const timeToMinutes = (hhmm: string) => {
    const [h, m] = hhmm.split(":").map(Number);
    return h * 60 + m;
  };

  const createDaypart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    let mask = 0;
    days.forEach((d) => (mask |= 1 << d));
    await api.createDaypart(id, {
      name: form.name,
      days_mask: mask,
      start_minute: timeToMinutes(form.start),
      end_minute: timeToMinutes(form.end),
      mode: "rule",
      rule: {},
      priority: form.priority,
    });
    setForm({ ...form, name: "" });
    load();
  };

  if (!channel) return <div className="card">Loading...</div>;

  return (
    <div>
      <div className="card">
        <h2>{channel.name} <span style={{ color: "var(--muted)" }}>#{channel.number}</span></h2>
        <p>Now playing: <strong>{now?.item?.title ?? "—"}</strong></p>
        <h3>Up next</h3>
        <ul className="next">
          {upcoming.slice(0, 10).map((u, i) => (
            <li key={i}>
              <time>{new Date(u.startMs).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time>
              {u.title}
            </li>
          ))}
        </ul>
      </div>

      <div className="card">
        <h2>Dayparts (appointment scheduling)</h2>
        <p style={{ color: "var(--muted)", fontSize: "0.85rem" }}>
          Pin a time block to a specific rule pool — e.g. cartoons every weekday morning — overriding the
          channel's default pool for that window. Higher priority wins on overlap. This starter form creates
          an empty-rule block (matches your whole default library); edit rule_json via the API for filtered blocks.
        </p>
        <form onSubmit={createDaypart}>
          <div className="row">
            <label>
              Name
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            </label>
            <label>
              Start
              <input type="time" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} />
            </label>
            <label>
              End
              <input type="time" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} />
            </label>
            <label>
              Priority
              <input type="number" value={form.priority} onChange={(e) => setForm({ ...form, priority: Number(e.target.value) })} />
            </label>
          </div>
          <div className="row">
            {DAY_LABELS.map((label, i) => (
              <label key={i} className="check">
                <input type="checkbox" checked={days.has(i)} onChange={() => toggleDay(i)} />
                {label}
              </label>
            ))}
          </div>
          <button type="submit">Add Daypart</button>
        </form>

        <div className="table-wrap">
        <table style={{ marginTop: "1rem" }}>
          <thead><tr><th>Name</th><th>Days</th><th>Window</th><th>Priority</th><th /></tr></thead>
          <tbody>
            {dayparts.map((dp) => (
              <tr key={dp.id}>
                <td>{dp.name}</td>
                <td>{DAY_LABELS.filter((_, i) => dp.days_mask & (1 << i)).join(", ")}</td>
                <td>{minutesToHHMM(dp.start_minute)}–{minutesToHHMM(dp.end_minute)}</td>
                <td>{dp.priority}</td>
                <td className="actions">
                  <button className="danger" onClick={() => id && api.deleteDaypart(id, dp.id).then(load)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import { api, GuideGrid } from "../api/client.js";

const PX_PER_MIN = 4;

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

export default function GuideGridPage() {
  const [data, setData] = useState<GuideGrid | null>(null);
  const [hours, setHours] = useState(4);

  useEffect(() => {
    api.guideGrid(hours).then(setData);
    const interval = setInterval(() => api.guideGrid(hours).then(setData), 60000);
    return () => clearInterval(interval);
  }, [hours]);

  if (!data) return <div className="card">Loading guide...</div>;

  const windowMin = data.windowMs / 60000;
  const HALF_HOUR = 30 * 60000;
  const ticks: number[] = [];
  for (let t = Math.ceil(data.now / HALF_HOUR) * HALF_HOUR; t < data.now + data.windowMs; t += HALF_HOUR) ticks.push(t);

  return (
    <div className="card">
      <div className="row" style={{ justifyContent: "space-between", marginBottom: "0.75rem" }}>
        <h2>TV Guide</h2>
        <label>
          Window
          <select value={hours} onChange={(e) => setHours(Number(e.target.value))}>
            <option value={2}>2 hours</option>
            <option value={4}>4 hours</option>
            <option value={8}>8 hours</option>
            <option value={24}>24 hours</option>
          </select>
        </label>
      </div>

      <div className="guide">
        <div style={{ minWidth: windowMin * PX_PER_MIN + 160 }}>
          <div className="line">
            <div className="name" />
            <div className="slots times">
              {ticks.map((t) => (
                <span key={t} style={{ left: ((t - data.now) / 60000) * PX_PER_MIN }}>
                  {clock(t)}
                </span>
              ))}
            </div>
          </div>
          {data.grid.map(({ channel, items }) => (
            <div key={channel.id} className="line">
              <div className="name">
                <strong>{channel.number}</strong>
                {channel.name}
              </div>
              <div className="slots">
                {items.map((item, i) => {
                  const startMin = (item.startMs - data.now) / 60000;
                  const left = Math.max(0, startMin) * PX_PER_MIN;
                  const endPx = ((item.endMs - data.now) / 60000) * PX_PER_MIN;
                  const kind = item.itemType === "bumper" ? " bumper" : startMin <= 0 ? " now" : "";
                  return (
                    <div
                      key={i}
                      title={`${item.title} (${clock(item.startMs)} to ${clock(item.endMs)})`}
                      className={`item${kind}`}
                      style={{ left, width: Math.max(endPx - left - 2, 6) }}
                    >
                      {item.title}
                      <small>{clock(item.startMs)}</small>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

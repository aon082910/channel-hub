import { useEffect, useState } from "react";
import { api, GuideGrid } from "../api/client.js";

const PX_PER_MIN = 3;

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

  return (
    <div className="card">
      <div className="row" style={{ justifyContent: "space-between" }}>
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

      <div style={{ overflowX: "auto" }}>
        <div style={{ minWidth: windowMin * PX_PER_MIN + 160 }}>
          {data.grid.map(({ channel, items }) => (
            <div key={channel.id} className="row" style={{ alignItems: "stretch", borderBottom: "1px solid var(--border)", padding: "0.5rem 0" }}>
              <div style={{ width: 150, flexShrink: 0 }}>
                <strong>{channel.number}</strong> {channel.name}
              </div>
              <div style={{ position: "relative", height: 44, flex: 1 }}>
                {items.map((item, i) => {
                  const startOffsetMin = (item.startMs - data.now) / 60000;
                  const durationMin = (item.endMs - item.startMs) / 60000;
                  const isBumper = item.itemType === "bumper";
                  return (
                    <div
                      key={i}
                      title={item.title}
                      style={{
                        position: "absolute",
                        left: Math.max(0, startOffsetMin) * PX_PER_MIN,
                        width: Math.max(durationMin * PX_PER_MIN - 2, 20),
                        height: "100%",
                        background: isBumper ? "#3a2e26" : "#22283a",
                        border: "1px solid var(--border)",
                        borderRadius: 4,
                        padding: "0.25rem 0.4rem",
                        fontSize: "0.75rem",
                        overflow: "hidden",
                        whiteSpace: "nowrap",
                        textOverflow: "ellipsis",
                        color: isBumper ? "#e0b98f" : "var(--text)",
                      }}
                    >
                      {item.title}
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

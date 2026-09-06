import { useEffect, useState } from "react";
import { api, MediaItem } from "../api/client.js";

interface Props {
  selected: Set<string>;
  onToggle: (id: string) => void;
}

export default function CatalogPicker({ selected, onToggle }: Props) {
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<MediaItem[]>([]);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    const handle = setTimeout(() => {
      api.searchCatalog({ q: query, itemType: "program", limit: 100 }).then((res) => {
        setItems(res.items);
        setTotal(res.total);
      });
    }, 200);
    return () => clearTimeout(handle);
  }, [query]);

  return (
    <div>
      <input
        placeholder="Search catalog by title, series, or genre..."
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        style={{ width: "100%", marginBottom: "0.5rem" }}
      />
      <div className="card" style={{ maxHeight: 280, overflowY: "auto" }}>
        {items.map((item) => (
          <label key={item.id} className="row" style={{ flexDirection: "row", alignItems: "center" }}>
            <input type="checkbox" checked={selected.has(item.id)} onChange={() => onToggle(item.id)} />
            {item.series_title ? `${item.series_title} — S${item.season_number ?? "?"}E${item.episode_number ?? "?"} — ${item.title}` : item.title}
            <span style={{ color: "var(--muted)" }}>
              ({Math.round(item.duration_ms / 60000)} min{item.source_name ? `, ${item.source_name}` : ""})
            </span>
          </label>
        ))}
        {items.length === 0 && <p style={{ color: "var(--muted)" }}>No matches.</p>}
        {total > items.length && <p style={{ color: "var(--muted)" }}>{total} total matches — refine your search to see more.</p>}
      </div>
    </div>
  );
}

import { Fragment, useEffect, useState } from "react";
import { api, ArchiveSearchResult, MediaItem, MediaSource } from "../api/client.js";

function ArchiveImportPanel({ onImported }: { onImported: () => void }) {
  const [query, setQuery] = useState("commercial");
  const [results, setResults] = useState<ArchiveSearchResult[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState("");

  const search = async () => {
    setStatus("Searching archive.org...");
    const res = await api.searchArchiveCommercials(query);
    setResults(res);
    setStatus(`${res.length} results.`);
  };

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const importSelected = async () => {
    const items = results.filter((r) => selected.has(r.identifier)).map((r) => ({ identifier: r.identifier, title: r.title }));
    if (!items.length) return;
    setStatus("Importing...");
    const res = await api.importArchiveCommercials(items);
    setStatus(`Imported ${res.imported.length}, failed ${res.failed.length}.`);
    setSelected(new Set());
    onImported();
  };

  return (
    <div className="card">
      <h2>Import Public-Domain Commercials from Archive.org</h2>
      <p style={{ color: "var(--muted)", fontSize: "0.85rem" }}>
        Pulls from archive.org's Prelinger Archive and Classic TV Commercials collections —
        vintage ads that are genuinely public domain, not a scrape of arbitrary sites. Imported
        clips land in a shared "Archive.org Commercials" source, already marked as bumpers.
      </p>
      <div className="row">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="search term, e.g. soda, cereal, 1950s" />
        <button type="button" onClick={search}>Search</button>
        <button type="button" className="secondary" onClick={importSelected} disabled={!selected.size}>
          Import {selected.size || ""} selected
        </button>
      </div>
      {status && <p>{status}</p>}
      {results.length > 0 && (
        <div style={{ maxHeight: 240, overflowY: "auto" }}>
          {results.map((r) => (
            <label key={r.identifier} className="check">
              <input type="checkbox" checked={selected.has(r.identifier)} onChange={() => toggle(r.identifier)} />
              {r.title}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

export default function MediaSourcesPage() {
  const [sources, setSources] = useState<MediaSource[]>([]);
  const [form, setForm] = useState<{ name: string; type: MediaSource["type"]; base_url: string; token: string; root_path: string; scan_cron: string }>({
    name: "",
    type: "plex",
    base_url: "",
    token: "",
    root_path: "",
    scan_cron: "",
  });
  const [status, setStatus] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [items, setItems] = useState<MediaItem[]>([]);

  const load = () => api.listSources().then(setSources);
  useEffect(() => { load(); }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.createSource({ ...form, scan_cron: form.scan_cron || null });
    setForm({ name: "", type: "plex", base_url: "", token: "", root_path: "", scan_cron: "" });
    load();
  };

  const scan = async (id: string) => {
    setStatus("Scanning...");
    try {
      const { scanned } = await api.scanSource(id);
      setStatus(`Scanned ${scanned} items.`);
      if (expanded === id) api.listSourceItems(id).then(setItems);
      load();
    } catch (err) {
      setStatus(`Scan failed: ${(err as Error).message}`);
    }
  };

  const setCron = async (id: string, cron: string) => {
    await api.updateSource(id, { scan_cron: cron || null });
    load();
  };

  const toggleExpand = async (id: string) => {
    if (expanded === id) {
      setExpanded(null);
      return;
    }
    setExpanded(id);
    setItems(await api.listSourceItems(id));
  };

  const setItemType = async (sourceId: string, itemId: string, item_type: "program" | "bumper") => {
    await api.setItemType(sourceId, itemId, item_type);
    setItems(await api.listSourceItems(sourceId));
  };

  return (
    <div>
      <div className="card">
        <h2>Add Media Source</h2>
        <form className="row" onSubmit={submit}>
          <label>
            Name
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          </label>
          <label>
            Type
            <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as MediaSource["type"] })}>
              <option value="plex">Plex</option>
              <option value="jellyfin">Jellyfin</option>
              <option value="emby">Emby</option>
              <option value="local">Local Folder</option>
            </select>
          </label>
          {form.type !== "local" ? (
            <>
              <label>
                Base URL
                <input
                  placeholder="http://192.168.1.10:32400"
                  value={form.base_url}
                  onChange={(e) => setForm({ ...form, base_url: e.target.value })}
                />
              </label>
              <label>
                Token / API Key
                <input value={form.token} onChange={(e) => setForm({ ...form, token: e.target.value })} />
              </label>
            </>
          ) : (
            <label>
              Root Path (inside container)
              <input
                placeholder="/media/movies"
                value={form.root_path}
                onChange={(e) => setForm({ ...form, root_path: e.target.value })}
              />
            </label>
          )}
          <label>
            Auto-rescan (cron, optional)
            <input placeholder="0 */6 * * *" value={form.scan_cron} onChange={(e) => setForm({ ...form, scan_cron: e.target.value })} />
          </label>
          <button type="submit">Add Source</button>
        </form>
      </div>

      <div className="card">
        <h2>Sources</h2>
        {status && <p>{status}</p>}
        <p style={{ color: "var(--muted)", fontSize: "0.85rem" }}>
          Tip: a small folder of station IDs / bumpers works well as its own "Bumpers" local-folder source —
          scan it, mark each clip as a bumper below, then pick that source on a channel's bumper setting.
        </p>
        <div className="table-wrap">
        <table>
          <thead>
            <tr><th>Name</th><th>Type</th><th>Location</th><th>Auto-rescan</th><th>Last scanned</th><th /></tr>
          </thead>
          <tbody>
            {sources.map((s) => (
              <Fragment key={s.id}>
                <tr>
                  <td>{s.name}</td>
                  <td>{s.type}</td>
                  <td>{s.base_url ?? s.root_path}</td>
                  <td>
                    <input
                      style={{ width: 110 }}
                      defaultValue={s.scan_cron ?? ""}
                      placeholder="off"
                      onBlur={(e) => e.target.value !== (s.scan_cron ?? "") && setCron(s.id, e.target.value)}
                    />
                  </td>
                  <td>{s.last_scanned_at ? new Date(s.last_scanned_at).toLocaleString() : "never"}</td>
                  <td className="actions">
                    <button onClick={() => scan(s.id)}>Scan</button>
                    <button className="secondary" onClick={() => toggleExpand(s.id)}>
                      {expanded === s.id ? "Hide items" : "View items"}
                    </button>
                    <button className="danger" onClick={() => api.deleteSource(s.id).then(load)}>Delete</button>
                  </td>
                </tr>
                {expanded === s.id && (
                  <tr>
                    <td colSpan={6}>
                      <div style={{ maxHeight: 280, overflowY: "auto" }}>
                        <table>
                          <thead><tr><th>Title</th><th>Duration</th><th>Type</th><th /></tr></thead>
                          <tbody>
                            {items.map((item) => (
                              <tr key={item.id}>
                                <td>{item.title}</td>
                                <td>{Math.round(item.duration_ms / 60000)} min</td>
                                <td>{item.item_type}</td>
                                <td>
                                  {item.item_type === "program" ? (
                                    <button className="secondary" onClick={() => setItemType(s.id, item.id, "bumper")}>
                                      Mark as bumper
                                    </button>
                                  ) : (
                                    <button className="secondary" onClick={() => setItemType(s.id, item.id, "program")}>
                                      Mark as program
                                    </button>
                                  )}
                                </td>
                              </tr>
                            ))}
                            {items.length === 0 && (
                              <tr><td colSpan={4} style={{ color: "var(--muted)" }}>No items scanned yet.</td></tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      <ArchiveImportPanel onImported={load} />
    </div>
  );
}

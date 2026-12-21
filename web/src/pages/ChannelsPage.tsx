import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, Channel, ChannelRule, FillerStyle, MediaSource, RATING_SCALE, SortMode } from "../api/client.js";
import CatalogPicker from "../components/CatalogPicker.js";

export default function ChannelsPage() {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [sources, setSources] = useState<MediaSource[]>([]);
  const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());

  const [form, setForm] = useState({
    number: 1,
    name: "",
    mode: "manual" as Channel["mode"],
    sort_mode: "sequential" as SortMode,
    bumper_source_id: "",
    bumper_every_n: "",
    pad_to_slot: false,
    filler_style: "bumpers" as FillerStyle,
    mid_break_minutes: "",
  });

  const [rule, setRule] = useState<{ genres: string; ratings: string; libraries: string; addedWithinDays: string; maxRating: string; yearFrom: string; yearTo: string }>({
    genres: "",
    ratings: "",
    libraries: "",
    addedWithinDays: "",
    maxRating: "",
    yearFrom: "",
    yearTo: "",
  });

  const [description, setDescription] = useState("");
  const [suggestStatus, setSuggestStatus] = useState("");

  const suggestFromDescription = async () => {
    if (!description.trim()) return;
    setSuggestStatus("Thinking...");
    const { rule: suggested, suggestedName } = await api.suggestRule(description);
    setForm((f) => ({ ...f, mode: "rule", name: f.name || suggestedName }));
    setRule({
      genres: suggested.genres?.join(", ") ?? "",
      ratings: suggested.ratings?.join(", ") ?? "",
      libraries: "",
      addedWithinDays: "",
      maxRating: suggested.maxRating ?? "",
      yearFrom: suggested.yearFrom ? String(suggested.yearFrom) : "",
      yearTo: suggested.yearTo ? String(suggested.yearTo) : "",
    });
    setSuggestStatus(`Filled in as "${suggestedName}" — review before creating.`);
  };

  const loadChannels = () => api.listChannels().then(setChannels);
  useEffect(() => {
    loadChannels();
    api.listSources().then(setSources);
  }, []);

  const toggleItem = (id: string) => {
    setSelectedItems((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const buildRulePayload = (): ChannelRule | undefined => {
    if (form.mode !== "rule") return undefined;
    const payload: ChannelRule = {};
    if (rule.genres.trim()) payload.genres = rule.genres.split(",").map((s) => s.trim()).filter(Boolean);
    if (rule.ratings.trim()) payload.ratings = rule.ratings.split(",").map((s) => s.trim()).filter(Boolean);
    if (rule.libraries.trim()) payload.libraries = rule.libraries.split(",").map((s) => s.trim()).filter(Boolean);
    if (rule.addedWithinDays.trim()) payload.addedWithinDays = Number(rule.addedWithinDays);
    if (rule.maxRating) payload.maxRating = rule.maxRating;
    if (rule.yearFrom.trim()) payload.yearFrom = Number(rule.yearFrom);
    if (rule.yearTo.trim()) payload.yearTo = Number(rule.yearTo);
    return payload;
  };

  const createChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.createChannel({
      number: Number(form.number),
      name: form.name,
      mode: form.mode,
      sort_mode: form.sort_mode,
      item_ids: form.mode === "manual" ? [...selectedItems] : undefined,
      rule: buildRulePayload(),
      bumper_source_id: form.bumper_source_id || null,
      bumper_every_n: form.bumper_every_n ? Number(form.bumper_every_n) : null,
      pad_to_slot: form.pad_to_slot,
      filler_style: form.filler_style,
      mid_break_minutes: form.mid_break_minutes ? Number(form.mid_break_minutes) : null,
    });
    setSelectedItems(new Set());
    setForm({ ...form, number: form.number + 1, name: "" });
    loadChannels();
  };

  const bumperSources = sources; // any source can host bumper clips; item_type marks which items are bumpers

  return (
    <div>
      <div className="card">
        <h2>Channels</h2>
        <div className="table-wrap">
        <table>
          <thead><tr><th>#</th><th>Name</th><th>Mode</th><th>Sort</th><th /></tr></thead>
          <tbody>
            {channels.map((c) => (
              <tr key={c.id}>
                <td className="num">{c.number}</td>
                <td><Link to={`/channels/${c.id}`}>{c.name}</Link></td>
                <td>{c.mode}</td>
                <td>{c.sort_mode.replace("_", " ")}</td>
                <td className="actions">
                  <Link className="button secondary" to={`/watch/${c.number}`}>Watch</Link>
                  <a className="button secondary" href={`/stream/${c.id}`} target="_blank" rel="noreferrer">Raw Stream</a>
                  <button className="danger" onClick={() => api.deleteChannel(c.id).then(loadChannels)}>Delete</button>
                </td>
              </tr>
            ))}
            {channels.length === 0 && <tr><td colSpan={5} className="muted">No channels yet. Create one below.</td></tr>}
          </tbody>
        </table>
        </div>
      </div>

      <div className="card">
        <h2>Describe a Channel</h2>
        <p style={{ color: "var(--muted)", fontSize: "0.85rem" }}>
          Try "90s action movies" or "family-friendly cartoons" — this fills the rule form below
          using keyword matching (genres, decades, family-friendly cues), not a live AI call.
        </p>
        <div className="row">
          <input style={{ flex: 1 }} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Describe your channel..." />
          <button type="button" className="secondary" onClick={suggestFromDescription}>Suggest</button>
        </div>
        {suggestStatus && <p style={{ color: "var(--muted)" }}>{suggestStatus}</p>}
      </div>

      <div className="card">
        <h2>Create Channel</h2>
        <form onSubmit={createChannel}>
          <div className="row">
            <label>
              Number
              <input type="number" value={form.number} onChange={(e) => setForm({ ...form, number: Number(e.target.value) })} required />
            </label>
            <label>
              Name
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            </label>
            <label>
              Mode
              <select value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value as Channel["mode"] })}>
                <option value="manual">Manual (pick items)</option>
                <option value="rule">Rule-based (auto-filter)</option>
              </select>
            </label>
            <label>
              Sort Mode
              <select value={form.sort_mode} onChange={(e) => setForm({ ...form, sort_mode: e.target.value as SortMode })}>
                <option value="sequential">Sequential</option>
                <option value="shuffle">Shuffle</option>
                <option value="round_robin">Round Robin</option>
                <option value="series_order">Series order (episodes in order)</option>
              </select>
            </label>
          </div>

          <div className="row">
            <label>
              Bumper source (optional)
              <select value={form.bumper_source_id} onChange={(e) => setForm({ ...form, bumper_source_id: e.target.value })}>
                <option value="">None</option>
                {bumperSources.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </label>
            <label>
              Insert bumper every N items
              <input
                type="number"
                min={1}
                placeholder="e.g. 2"
                value={form.bumper_every_n}
                onChange={(e) => setForm({ ...form, bumper_every_n: e.target.value })}
              />
            </label>
            <label className="check">
              <input type="checkbox" checked={form.pad_to_slot} onChange={(e) => setForm({ ...form, pad_to_slot: e.target.checked })} />
              Pad to exact time-slot boundary
            </label>
            {form.pad_to_slot && (
              <label>
                Filler style
                <select value={form.filler_style} onChange={(e) => setForm({ ...form, filler_style: e.target.value as FillerStyle })}>
                  <option value="bumpers">Bumper clips only</option>
                  <option value="returning_soon">"Returning Soon" countdown (no clips needed)</option>
                  <option value="both">Bumpers, then countdown for the remainder</option>
                </select>
              </label>
            )}
            <label>
              Commercial breaks every (minutes)
              <input
                type="number"
                min={1}
                placeholder="e.g. 15 (blank = off)"
                value={form.mid_break_minutes}
                onChange={(e) => setForm({ ...form, mid_break_minutes: e.target.value })}
              />
            </label>
          </div>
          <p style={{ color: "var(--muted)", fontSize: "0.85rem" }}>
            Mark items as bumpers first on the Media Sources page, then pick that source here (or import some
            from Archive.org's public-domain commercials on the Media Sources page). "Returning Soon" needs no
            bumper clips at all — it renders a live "&lt;Next Show&gt; returns in MM:SS" screen on the fly.
            "Commercial breaks every N minutes" splits any program longer than that into segments with a bumper
            break in between — like Plex Live TV's mid-show ad breaks — and needs a bumper source set above.
          </p>

          {form.mode === "rule" ? (
            <div className="card">
              <h3 style={{ marginTop: 0 }}>Rule filters</h3>
              <div className="row">
                <label>
                  Genres (comma-separated)
                  <input value={rule.genres} onChange={(e) => setRule({ ...rule, genres: e.target.value })} placeholder="Comedy, Action" />
                </label>
                <label>
                  Ratings (comma-separated, exact match)
                  <input value={rule.ratings} onChange={(e) => setRule({ ...rule, ratings: e.target.value })} placeholder="PG, PG-13" />
                </label>
                <label>
                  Libraries (comma-separated)
                  <input value={rule.libraries} onChange={(e) => setRule({ ...rule, libraries: e.target.value })} placeholder="Movies" />
                </label>
                <label>
                  Added within (days)
                  <input type="number" value={rule.addedWithinDays} onChange={(e) => setRule({ ...rule, addedWithinDays: e.target.value })} />
                </label>
                <label>
                  Release year from
                  <input type="number" value={rule.yearFrom} onChange={(e) => setRule({ ...rule, yearFrom: e.target.value })} placeholder="1990" />
                </label>
                <label>
                  Release year to
                  <input type="number" value={rule.yearTo} onChange={(e) => setRule({ ...rule, yearTo: e.target.value })} placeholder="1999" />
                </label>
                <label>
                  Max rating (parental filter)
                  <select value={rule.maxRating} onChange={(e) => setRule({ ...rule, maxRating: e.target.value })}>
                    <option value="">No limit</option>
                    {RATING_SCALE.map((r) => (
                      <option key={r} value={r}>{r} and below</option>
                    ))}
                  </select>
                </label>
              </div>
              <p style={{ color: "var(--muted)", fontSize: "0.85rem" }}>
                When a max rating is set, items with no rating on file are excluded for safety.
              </p>
            </div>
          ) : (
            <>
              <h3>Pick items</h3>
              <CatalogPicker selected={selectedItems} onToggle={toggleItem} />
            </>
          )}

          <button type="submit" disabled={form.mode === "manual" && selectedItems.size === 0}>
            {form.mode === "manual" ? `Create Channel (${selectedItems.size} items)` : "Create Rule-Based Channel"}
          </button>
        </form>
      </div>
    </div>
  );
}

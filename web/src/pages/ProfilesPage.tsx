import { useEffect, useState } from "react";
import { api, Channel, Profile } from "../api/client.js";

export default function ProfilesPage() {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [form, setForm] = useState({ name: "", pin: "", allowedIds: new Set<string>(), restrictChannels: false });

  const load = () => api.listProfiles().then(setProfiles);
  useEffect(() => {
    load();
    api.listChannels().then(setChannels);
  }, []);

  const toggleChannel = (id: string) => {
    setForm((prev) => {
      const next = new Set(prev.allowedIds);
      next.has(id) ? next.delete(id) : next.add(id);
      return { ...prev, allowedIds: next };
    });
  };

  const createProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.createProfile({
      name: form.name,
      pin: form.pin || undefined,
      allowed_channel_ids: form.restrictChannels ? [...form.allowedIds] : undefined,
    });
    setForm({ name: "", pin: "", allowedIds: new Set(), restrictChannels: false });
    load();
  };

  return (
    <div>
      <div className="card">
        <h2>Profiles</h2>
        <p style={{ color: "var(--muted)" }}>
          "Who's watching" shortcuts for the Watch page — an optional PIN and channel allowlist
          per household member. This is a convenience lock within the dashboard, not a
          replacement for the admin login (<code>ADMIN_USER</code>/<code>ADMIN_PASSWORD</code>):
          anyone who can already reach the dashboard can see this profile list.
        </p>
        <form onSubmit={createProfile}>
          <div className="row">
            <label>
              Name
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            </label>
            <label>
              PIN (optional)
              <input type="password" inputMode="numeric" value={form.pin} onChange={(e) => setForm({ ...form, pin: e.target.value })} placeholder="e.g. 1234" />
            </label>
            <label style={{ flexDirection: "row", alignItems: "center", gap: "0.4rem" }}>
              <input type="checkbox" checked={form.restrictChannels} onChange={(e) => setForm({ ...form, restrictChannels: e.target.checked })} />
              Restrict to specific channels
            </label>
          </div>
          {form.restrictChannels && (
            <div className="card" style={{ maxHeight: 200, overflowY: "auto" }}>
              {channels.map((c) => (
                <label key={c.id} className="row" style={{ flexDirection: "row", alignItems: "center" }}>
                  <input type="checkbox" checked={form.allowedIds.has(c.id)} onChange={() => toggleChannel(c.id)} />
                  {c.number} — {c.name}
                </label>
              ))}
            </div>
          )}
          <button type="submit">Add Profile</button>
        </form>
      </div>

      <div className="card">
        <table>
          <thead><tr><th>Name</th><th>PIN</th><th>Channels</th><th /></tr></thead>
          <tbody>
            {profiles.map((p) => (
              <tr key={p.id}>
                <td>{p.name}</td>
                <td>{p.hasPin ? "locked" : "—"}</td>
                <td>{p.allowed_channel_ids ? `${JSON.parse(p.allowed_channel_ids).length} allowed` : "all channels"}</td>
                <td><button className="danger" onClick={() => api.deleteProfile(p.id).then(load)}>Delete</button></td>
              </tr>
            ))}
            {profiles.length === 0 && <tr><td colSpan={4} style={{ color: "var(--muted)" }}>No profiles yet — Watch works for anyone with dashboard access.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

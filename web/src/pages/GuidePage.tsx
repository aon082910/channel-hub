export default function GuidePage() {
  const origin = window.location.origin;
  return (
    <div className="card">
      <h2>Guide &amp; Player Links</h2>
      <p>Standard IPTV clients (VLC, TiviMate, Jellyfin, generic M3U/XMLTV players):</p>
      <p>M3U playlist: <code>{origin}/playlist.m3u</code></p>
      <p>XMLTV guide: <code>{origin}/epg.xml</code></p>

      <h3>Plex Live TV / HDHomeRun-aware clients</h3>
      <p>
        Channel-Hub announces itself as an HDHomeRun tuner over SSDP, so Plex should auto-discover it under
        Live TV &amp; DVR → Set Up Plex Tuner. If auto-discovery doesn't fire (common across Docker bridge
        networks), add it manually using:
      </p>
      <p>Discovery URL: <code>{origin}/discover.json</code></p>
      <p>Lineup URL: <code>{origin}/lineup.json</code></p>

      <h3>Adaptive HLS</h3>
      <p>For clients that prefer segmented HLS over a single raw MPEG-TS stream, per-channel playlists are at:</p>
      <p><code>{origin}/hls/&lt;channelId&gt;/playlist.m3u8</code></p>

      <p>Individual channel MPEG-TS streams and IDs are listed on the Channels page under "Preview Stream".</p>
    </div>
  );
}

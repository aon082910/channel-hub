import { NavLink, Route, Routes } from "react-router-dom";
import MediaSourcesPage from "./pages/MediaSourcesPage.js";
import ChannelsPage from "./pages/ChannelsPage.js";
import ChannelDetailPage from "./pages/ChannelDetailPage.js";
import GuideGridPage from "./pages/GuideGridPage.js";
import GuidePage from "./pages/GuidePage.js";
import SettingsPage from "./pages/SettingsPage.js";
import WatchPage from "./pages/WatchPage.js";
import HealthPage from "./pages/HealthPage.js";
import RecordingsPage from "./pages/RecordingsPage.js";
import ProfilesPage from "./pages/ProfilesPage.js";

export default function App() {
  return (
    <div className="app-shell">
      <header className="topbar">
        <h1>Channel-Hub</h1>
        <nav>
          <NavLink to="/" end>Channels</NavLink>
          <NavLink to="/sources">Media Sources</NavLink>
          <NavLink to="/tv-guide">TV Guide</NavLink>
          <NavLink to="/watch/1">Watch</NavLink>
          <NavLink to="/recordings">Recordings</NavLink>
          <NavLink to="/profiles">Profiles</NavLink>
          <NavLink to="/health">Health</NavLink>
          <NavLink to="/guide">Links</NavLink>
          <NavLink to="/settings">Settings</NavLink>
        </nav>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<ChannelsPage />} />
          <Route path="/channels/:id" element={<ChannelDetailPage />} />
          <Route path="/sources" element={<MediaSourcesPage />} />
          <Route path="/tv-guide" element={<GuideGridPage />} />
          <Route path="/watch/:number" element={<WatchPage />} />
          <Route path="/recordings" element={<RecordingsPage />} />
          <Route path="/profiles" element={<ProfilesPage />} />
          <Route path="/health" element={<HealthPage />} />
          <Route path="/guide" element={<GuidePage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Routes>
      </main>
    </div>
  );
}

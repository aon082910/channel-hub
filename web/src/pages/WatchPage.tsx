import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import Hls from "hls.js";
import { api, Channel, Profile } from "../api/client.js";

const ACTIVE_PROFILE_KEY = "channel-hub-active-profile";

declare global {
  interface Window {
    __onGCastApiAvailable?: (isAvailable: boolean) => void;
  }
}

function useProfileGate() {
  const [profiles, setProfiles] = useState<Profile[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(localStorage.getItem(ACTIVE_PROFILE_KEY));
  const [pinTarget, setPinTarget] = useState<Profile | null>(null);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState("");

  useEffect(() => {
    api.listProfiles().then(setProfiles);
  }, []);

  const selectProfile = async (profile: Profile) => {
    if (!profile.hasPin) {
      localStorage.setItem(ACTIVE_PROFILE_KEY, profile.id);
      setActiveId(profile.id);
      return;
    }
    setPinTarget(profile);
    setPinError("");
  };

  const submitPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinTarget) return;
    const res = await api.verifyPin(pinTarget.id, pinInput).catch(() => null);
    if (!res) {
      setPinError("Could not check the PIN. After 10 wrong PINs, wait 15 minutes.");
    } else if (res.ok) {
      localStorage.setItem(ACTIVE_PROFILE_KEY, pinTarget.id);
      setActiveId(pinTarget.id);
      setPinTarget(null);
      setPinInput("");
    } else {
      setPinError("Wrong PIN");
    }
  };

  const switchProfile = () => {
    localStorage.removeItem(ACTIVE_PROFILE_KEY);
    setActiveId(null);
  };

  const active = profiles?.find((p) => p.id === activeId) ?? null;
  const allowedChannelIds: string[] | null = active?.allowed_channel_ids ? JSON.parse(active.allowed_channel_ids) : null;
  const needsPicker = !!profiles && profiles.length > 0 && !active;

  return { profiles, active, allowedChannelIds, needsPicker, pinTarget, pinInput, setPinInput, pinError, selectProfile, submitPin, switchProfile, setPinTarget };
}

function CastButtons({ channelId }: { channelId: string }) {
  const [castReady, setCastReady] = useState(false);

  useEffect(() => {
    if (document.getElementById("cast-sender-script")) {
      setCastReady(!!window.cast);
      return;
    }
    window.__onGCastApiAvailable = (isAvailable: boolean) => {
      if (!isAvailable) return;
      window.cast.framework.CastContext.getInstance().setOptions({
        receiverApplicationId: chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
        autoJoinPolicy: chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED,
      });
      setCastReady(true);
    };
    const script = document.createElement("script");
    script.id = "cast-sender-script";
    script.src = "https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1";
    document.head.appendChild(script);
  }, []);

  const castToChromecast = () => {
    if (!castReady) return;
    const castSession = window.cast.framework.CastContext.getInstance().getCurrentSession();
    const url = `${window.location.origin}/hls/${channelId}/playlist.m3u8`;
    const mediaInfo = new chrome.cast.media.MediaInfo(url, "application/x-mpegURL");
    const request = new chrome.cast.media.LoadRequest(mediaInfo);
    if (castSession) {
      castSession.loadMedia(request);
    } else {
      window.cast.framework.CastContext.getInstance().requestSession().then((session: any) => session.loadMedia(request));
    }
  };

  const airPlaySupported = typeof document !== "undefined" && "webkitShowPlaybackTargetPicker" in document.createElement("video");

  return (
    <>
      {castReady && <button className="secondary" onClick={castToChromecast}>Cast</button>}
      {airPlaySupported && (
        <button
          className="secondary"
          onClick={(e) => {
            const video = (e.currentTarget.closest(".card") as HTMLElement)?.querySelector("video") as any;
            video?.webkitShowPlaybackTargetPicker?.();
          }}
        >
          AirPlay
        </button>
      )}
    </>
  );
}

export default function WatchPage() {
  const { number } = useParams<{ number: string }>();
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);

  const [channels, setChannels] = useState<Channel[]>([]);
  const [streamToken, setStreamToken] = useState<string | null>(null);
  const [nowTitle, setNowTitle] = useState<string>("");
  const [error, setError] = useState<string>("");

  const gate = useProfileGate();

  useEffect(() => {
    api.listChannels().then(setChannels);
    api.streamToken().then((res) => setStreamToken(res.token));
  }, []);

  const visibleChannels = gate.allowedChannelIds ? channels.filter((c) => gate.allowedChannelIds!.includes(c.id)) : channels;
  const channel = visibleChannels.find((c) => String(c.number) === number) ?? null;

  useEffect(() => {
    if (!channel || !videoRef.current) return;
    setError("");
    api.channelNow(channel.id).then((res) => setNowTitle((res.now as any)?.item?.title ?? ""));

    let url = `/hls/${channel.id}/playlist.m3u8`;
    if (streamToken) url += `?token=${encodeURIComponent(streamToken)}`;

    const video = videoRef.current;
    hlsRef.current?.destroy();

    if (Hls.isSupported()) {
      const hls = new Hls({ liveSyncDurationCount: 3 });
      hlsRef.current = hls;
      hls.loadSource(url);
      hls.attachMedia(video);
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (data.fatal) setError(`Playback error: ${data.details}`);
      });
      video.play().catch(() => {});
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = url;
      video.play().catch(() => {});
    } else {
      setError("This browser doesn't support HLS playback.");
    }

    return () => {
      hlsRef.current?.destroy();
      hlsRef.current = null;
    };
  }, [channel?.id, streamToken]);

  const sorted = [...visibleChannels].sort((a, b) => a.number - b.number);
  const goToOffset = (offset: number) => {
    if (!sorted.length || !channel) return;
    const idx = sorted.findIndex((c) => c.id === channel.id);
    const next = sorted[(idx + offset + sorted.length) % sorted.length];
    navigate(`/watch/${next.number}`);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowUp") goToOffset(-1);
      if (e.key === "ArrowDown") goToOffset(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (gate.needsPicker) {
    return (
      <div className="card">
        <h2>Who's watching?</h2>
        <div className="grid">
          {gate.profiles!.map((p) => (
            <button key={p.id} className="secondary" onClick={() => gate.selectProfile(p)}>
              {p.name}{p.hasPin ? " (PIN)" : ""}
            </button>
          ))}
        </div>
        {gate.pinTarget && (
          <form onSubmit={gate.submitPin} className="row" style={{ marginTop: "1rem" }}>
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              placeholder={`PIN for ${gate.pinTarget.name}`}
              value={gate.pinInput}
              onChange={(e) => gate.setPinInput(e.target.value)}
            />
            <button type="submit">Unlock</button>
            {gate.pinError && <span className="bad">{gate.pinError}</span>}
          </form>
        )}
      </div>
    );
  }

  if (!channels.length) return <div className="card">Loading channels...</div>;
  if (!channel) return <div className="card">Channel {number} not found or not available on this profile. <a href="/">Back to channels</a>.</div>;

  return (
    <div className="card">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2><span className="ok">{channel.number}</span> {channel.name}</h2>
        <div className="row">
          <button className="secondary" onClick={() => goToOffset(-1)}>◀ Prev</button>
          <button className="secondary" onClick={() => goToOffset(1)}>Next ▶</button>
          <CastButtons channelId={channel.id} />
          {gate.active && <button className="secondary" onClick={gate.switchProfile}>Switch profile</button>}
        </div>
      </div>
      <p style={{ color: "var(--muted)" }}>
        Now playing: {nowTitle || "—"} <span style={{ fontSize: "0.8rem" }}>(↑/↓ to change channel)</span>
        {gate.active && <span style={{ fontSize: "0.8rem" }}> · watching as {gate.active.name}</span>}
      </p>
      {error && <p className="bad">{error}</p>}
      <video ref={videoRef} controls autoPlay muted className="player" />
    </div>
  );
}

"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, Download, Loader2, Maximize, Minimize, Pause, Play, Repeat, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { cn } from "@/lib/utils";

/** The speeds the menu offers, slowest first. */
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];
/** How long the controls stay up after the pointer last moved, while the clip plays. */
const IDLE_MS = 2500;
/** In Auto, this many stalls on the original and it moves down to the smaller copy for good. */
const STALLS_BEFORE_LITE = 2;

/**
 * Whether the browser says the connection is slow or the person asked to save data — where it says anything:
 * Chrome and Android do, Safari and Firefox do not (and then Auto starts on the original and relies on stalls).
 */
export function slowConnection() {
  if (typeof navigator === "undefined") return false;
  const link = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string; downlink?: number } }).connection;
  if (!link) return false;
  return Boolean(link.saveData) || ["slow-2g", "2g", "3g"].includes(link.effectiveType ?? "") || (link.downlink != null && link.downlink < 2.5);
}

/** 75 → "1:15". */
function clock(seconds: number) {
  const whole = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/**
 * A clip in the player everyone already knows how to use — YouTube's: the picture fitted on black, a big
 * play button while it is paused, and one bar of controls along the bottom that steps aside while it plays.
 * It never starts on its own: a clip here is a deliverable to inspect before it is downloaded.
 *
 * YouTube's keys too, once it has focus: Space or K plays and pauses, ← and → step a second, F is full
 * screen, M mutes. Tints are literal colours (`#ffffff4d`), not `white/…`: the light theme turns those into
 * black tints (globals.css), and this player is dark in both themes.
 */
export function VideoPlayer({
  src,
  liteSrc,
  qualities,
  poster,
  loop: loopAtStart = false,
  title,
  subtitle,
  onDownload,
  className,
}: {
  src: string;
  /** The smaller copy of `src`. With it the bar gets a quality menu: Auto, the original, the smaller one. */
  liteSrc?: string | null;
  /** What to call the two copies in that menu — "1080p" and "720p". */
  qualities?: { high: string; low: string };
  poster?: string;
  /** Start with looping on — for a 360°, which is made to loop. */
  loop?: boolean;
  /** Named across the top of the picture while the controls are up. */
  title?: string;
  subtitle?: string;
  /** Adds a download button to the control bar. */
  onDownload?: (copy: "high" | "low") => void;
  /** Its size; the picture is fitted inside it, on black. */
  className?: string;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const idleTimer = useRef<number | undefined>(undefined);
  const tapOnlyWakes = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  const [loop, setLoop] = useState(loopAtStart);
  const [speed, setSpeed] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  /** Filling the window by CSS, where the browser would not go full screen. */
  const [fitted, setFitted] = useState(false);
  const [idle, setIdle] = useState(false);
  const [speedOpen, setSpeedOpen] = useState(false);
  const speedRef = useRef<HTMLDivElement>(null);
  const [qualityOpen, setQualityOpen] = useState(false);
  const qualityRef = useRef<HTMLDivElement>(null);
  /** With a smaller copy, Download asks which one — original or smaller — like a quality-by-quality save. */
  const [downloadOpen, setDownloadOpen] = useState(false);
  const downloadRef = useRef<HTMLDivElement>(null);
  /** What the viewer picked. Auto is the default: the smaller copy only where the connection needs it. */
  const [quality, setQuality] = useState<"auto" | "high" | "low">("auto");
  /** In Auto: whether the smaller copy is the one playing — decided by the connection, then by stalls. */
  const [autoLow, setAutoLow] = useState(slowConnection);
  const stalls = useRef(0);
  /** Where to carry on from once a different copy has loaded. */
  const resume = useRef<{ time: number; play: boolean } | null>(null);

  const hasLite = Boolean(liteSrc && qualities);
  const useLow = hasLite && (quality === "low" || (quality === "auto" && autoLow));
  const activeSrc = useLow && liteSrc ? liteSrc : src;

  // Either menu closes on a press anywhere outside it.
  useEffect(() => {
    if (!speedOpen && !qualityOpen && !downloadOpen) return;
    const close = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!speedRef.current?.contains(target)) setSpeedOpen(false);
      if (!qualityRef.current?.contains(target)) setQualityOpen(false);
      if (!downloadRef.current?.contains(target)) setDownloadOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [speedOpen, qualityOpen, downloadOpen]);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === frameRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      window.clearTimeout(idleTimer.current);
    };
  }, []);

  // The bar follows every frame while playing — `timeupdate` alone moves it in visible quarter-second jumps.
  useEffect(() => {
    if (!playing) return;
    let frame = requestAnimationFrame(function tick() {
      setTime(videoRef.current?.currentTime ?? 0);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  function togglePlay() {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused || video.ended) void video.play();
    else video.pause();
  }

  function seek(to: number) {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration)) return;
    video.currentTime = Math.min(Math.max(to, 0), video.duration);
    setTime(video.currentTime);
  }

  function toggleMute() {
    const video = videoRef.current;
    if (video) video.muted = !video.muted;
  }

  /** Notes where the clip is, so the other copy picks up from the same moment instead of the start. */
  function keepPlace() {
    const video = videoRef.current;
    if (video) resume.current = { time: video.currentTime, play: !video.paused && !video.ended };
  }

  function chooseQuality(next: "auto" | "high" | "low") {
    setQualityOpen(false);
    const willUseLow = next === "low" || (next === "auto" && autoLow);
    if (willUseLow !== useLow) keepPlace();
    setQuality(next);
  }

  /** A stall (not a seek) in Auto: after a couple, the original is too heavy for this connection. */
  function noteStall(video: HTMLVideoElement) {
    if (quality !== "auto" || !hasLite || autoLow || video.seeking) return;
    stalls.current += 1;
    if (stalls.current >= STALLS_BEFORE_LITE) {
      keepPlace();
      setAutoLow(true);
    }
  }

  function chooseSpeed(next: number) {
    if (videoRef.current) videoRef.current.playbackRate = next;
    setSpeed(next);
    setSpeedOpen(false);
  }

  function toggleFullscreen() {
    if (fitted) {
      setFitted(false);
      return;
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen();
      return;
    }
    const frame = frameRef.current;
    if (frame?.requestFullscreen) {
      // Refused where the page may not go full screen (an embedded view, some tablets): fill the window instead.
      frame.requestFullscreen().catch(() => setFitted(true));
      return;
    }
    // An iPhone puts only the video itself full screen, in its own player; anything else fills the window.
    const video = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (video?.webkitEnterFullscreen) video.webkitEnterFullscreen();
    else setFitted(true);
  }

  /** Brings the controls back, and puts them away once the pointer has rested a moment. */
  function wake() {
    setIdle(false);
    window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => setIdle(true), IDLE_MS);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const key = event.key.toLowerCase();
    if (key === "escape" && (speedOpen || qualityOpen || downloadOpen || fitted)) {
      if (speedOpen || qualityOpen || downloadOpen) {
        setSpeedOpen(false);
        setQualityOpen(false);
        setDownloadOpen(false);
      } else setFitted(false);
      event.preventDefault();
      return;
    }
    // A focused button answers Space itself; toggling here as well would undo its press.
    if ((key === " " && !(event.target instanceof HTMLButtonElement)) || key === "k") togglePlay();
    else if (key === "arrowleft" || key === "arrowright") seek((videoRef.current?.currentTime ?? 0) + (key === "arrowleft" ? -1 : 1));
    else if (key === "f") toggleFullscreen();
    else if (key === "m") toggleMute();
    else return;
    event.preventDefault();
    wake();
  }

  const progress = duration ? Math.min(100, (time / duration) * 100) : 0;
  const controlsUp = !playing || !idle || speedOpen || qualityOpen || downloadOpen;
  const full = fullscreen || fitted;

  return (
    <div
      ref={frameRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerMove={wake}
      onPointerDown={(event) => {
        // On a touch screen the first tap on a hidden bar only brings it back, as on YouTube's phone app.
        tapOnlyWakes.current = event.pointerType === "touch" && playing && idle;
        wake();
      }}
      onPointerLeave={() => setIdle(true)}
      className={cn(
        "relative isolate overflow-hidden bg-black outline-none focus-visible:ring-2 focus-visible:ring-gold",
        full ? "rounded-none" : "rounded-xl",
        !controlsUp && "cursor-none",
        className,
        fitted && "!fixed !inset-0 !z-[60] !aspect-auto !h-full !w-full !max-w-none"
      )}
    >
      <video
        ref={videoRef}
        src={activeSrc}
        poster={poster}
        loop={loop}
        playsInline
        preload="metadata"
        onClick={() => {
          if (!tapOnlyWakes.current) togglePlay();
          tapOnlyWakes.current = false;
        }}
        onDoubleClick={toggleFullscreen}
        onPlay={() => {
          setPlaying(true);
          setEnded(false);
          wake();
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => setEnded(true)}
        onWaiting={(event) => {
          setBuffering(true);
          noteStall(event.currentTarget);
        }}
        onPlaying={() => setBuffering(false)}
        // A different copy has been put in: it starts from the top, so carry on from where the other one was.
        onEmptied={() => setPlaying(false)}
        onLoadedMetadata={(event) => {
          const video = event.currentTarget;
          video.playbackRate = speed;
          const place = resume.current;
          if (!place) return;
          resume.current = null;
          video.currentTime = Math.min(place.time, video.duration || place.time);
          setTime(video.currentTime);
          if (place.play) void video.play();
        }}
        onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
        onDurationChange={(event) => setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
        onVolumeChange={(event) => setMuted(event.currentTarget.muted)}
        className="absolute inset-0 h-full w-full object-contain"
      />

      {playing && buffering ? (
        <Loader2 size={40} className="pointer-events-none absolute left-1/2 top-1/2 -ml-5 -mt-5 animate-spin text-white/90" />
      ) : !playing ? (
        <button
          type="button"
          onClick={togglePlay}
          aria-label={ended ? "Play again" : "Play"}
          className="absolute left-1/2 top-1/2 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white shadow-lg ring-1 ring-[#ffffff2e] backdrop-blur-sm transition-transform hover:scale-105"
        >
          {ended ? <RotateCcw size={26} /> : <Play size={28} fill="currentColor" className="ml-1" />}
        </button>
      ) : null}

      {title && (
        <div
          className={cn(
            "pointer-events-none absolute inset-x-0 top-0 bg-gradient-to-b from-black/70 to-transparent px-4 pb-8 pt-3 transition-opacity duration-300",
            controlsUp ? "opacity-100" : "opacity-0"
          )}
        >
          <p className="truncate text-sm font-semibold text-white">{title}</p>
          {subtitle && <p className="truncate text-[11px] text-white/65">{subtitle}</p>}
        </div>
      )}

      <div
        className={cn(
          "absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-3 pb-2 pt-6 transition-opacity duration-300 sm:pt-12",
          controlsUp ? "opacity-100" : "pointer-events-none opacity-0"
        )}
      >
        {/* The track is drawn; an invisible range input on top does the seeking, keys and screen readers included. */}
        <div className="group/seek relative flex h-6 items-center sm:h-4">
          <div className="pointer-events-none relative h-1 w-full rounded-full bg-[#ffffff4d] transition-[height] duration-150 group-hover/seek:h-1.5">
            <div className="absolute inset-y-0 left-0 rounded-full bg-gold-bright" style={{ width: `${progress}%` }} />
            <div
              className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 scale-0 rounded-full bg-gold-bright shadow transition-transform duration-150 group-hover/seek:scale-100"
              style={{ left: `${progress}%` }}
            />
          </div>
          <input
            type="range"
            min={0}
            max={duration || 0}
            step="any"
            value={Math.min(time, duration || 0)}
            onChange={(event) => seek(Number(event.target.value))}
            aria-label="Seek"
            aria-valuetext={`${clock(time)} of ${clock(duration)}`}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </div>

        <div className="mt-0.5 flex items-center gap-0.5 text-white">
          <ControlButton label={playing ? "Pause (k)" : "Play (k)"} onClick={togglePlay}>
            {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
          </ControlButton>
          <ControlButton label={muted ? "Unmute (m)" : "Mute (m)"} onClick={toggleMute}>
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </ControlButton>
          <span className="ml-1.5 select-none text-[12px] font-medium tabular-nums text-white/90">
            {clock(time)} <span className="text-white/55">/ {clock(duration)}</span>
          </span>
          <span className="flex-1" />
          {/* Left off a phone-width bar, where it would not fit beside the rest. */}
          <span className="hidden sm:block">
            <ControlButton label="Loop" pressed={loop} onClick={() => setLoop((on) => !on)}>
              <Repeat size={17} />
            </ControlButton>
          </span>
          {hasLite && qualities && (
            <div ref={qualityRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setSpeedOpen(false);
                  setQualityOpen((open) => !open);
                }}
                title="Quality"
                aria-label={`Quality, ${quality === "auto" ? `Auto (${useLow ? qualities.low : qualities.high})` : useLow ? qualities.low : qualities.high}`}
                aria-haspopup="menu"
                aria-expanded={qualityOpen}
                className="h-9 rounded-full px-2 text-[12px] font-semibold text-white/90 transition-colors hover:bg-[#ffffff1f] hover:text-white sm:h-8"
              >
                {quality === "auto" ? "Auto" : useLow ? qualities.low : qualities.high}
              </button>
              {qualityOpen && (
                <div role="menu" className="absolute bottom-10 right-0 w-48 overflow-hidden rounded-xl bg-black/90 py-1 shadow-xl ring-1 ring-[#ffffff26] backdrop-blur">
                  {(
                    [
                      ["auto", "Auto", `Playing ${useLow ? qualities.low : qualities.high}`],
                      ["high", qualities.high, "Original"],
                      ["low", qualities.low, "Smaller · saves data"],
                    ] as const
                  ).map(([value, label, note]) => (
                    <button
                      key={value}
                      type="button"
                      role="menuitemradio"
                      aria-checked={quality === value}
                      onClick={() => chooseQuality(value)}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-white/85 transition-colors hover:bg-[#ffffff1f] hover:text-white"
                    >
                      <Check size={13} className={cn("shrink-0", quality !== value && "invisible")} />
                      <span className="flex-1">{label}</span>
                      <span className="text-[10px] text-white/50">{note}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div ref={speedRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setQualityOpen(false);
                setSpeedOpen((open) => !open);
              }}
              title="Playback speed"
              aria-label={`Playback speed, ${speed}×`}
              aria-haspopup="menu"
              aria-expanded={speedOpen}
              className="h-9 min-w-10 rounded-full px-2 text-[12px] sm:h-8 font-semibold tabular-nums text-white/90 transition-colors hover:bg-[#ffffff1f] hover:text-white"
            >
              {speed}×
            </button>
            {speedOpen && (
              <div role="menu" className="absolute bottom-10 right-0 w-36 overflow-hidden rounded-xl bg-black/90 py-1 shadow-xl ring-1 ring-[#ffffff26] backdrop-blur">
                {SPEEDS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    role="menuitemradio"
                    aria-checked={option === speed}
                    onClick={() => chooseSpeed(option)}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-white/85 transition-colors hover:bg-[#ffffff1f] hover:text-white"
                  >
                    <Check size={13} className={cn("shrink-0", option !== speed && "invisible")} />
                    <span className="flex-1 tabular-nums">{option === 1 ? "Normal" : `${option}×`}</span>
                    {option === SPEEDS[0] && <span className="text-[10px] text-white/50">slowest</span>}
                    {option === SPEEDS[SPEEDS.length - 1] && <span className="text-[10px] text-white/50">fastest</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
          {onDownload && (
            <div ref={downloadRef} className="relative">
              <ControlButton
                label="Download"
                onClick={() => {
                  if (!hasLite) return onDownload("high");
                  setSpeedOpen(false);
                  setQualityOpen(false);
                  setDownloadOpen((open) => !open);
                }}
              >
                <Download size={17} />
              </ControlButton>
              {downloadOpen && qualities && (
                <div role="menu" className="absolute bottom-10 right-0 w-52 overflow-hidden rounded-xl bg-black/90 py-1 shadow-xl ring-1 ring-[#ffffff26] backdrop-blur">
                  <p className="px-3 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-white/45">Download</p>
                  {(
                    [
                      ["high", qualities.high, "Original · best quality"],
                      ["low", qualities.low, "Smaller file"],
                    ] as const
                  ).map(([copy, label, note]) => (
                    <button
                      key={copy}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setDownloadOpen(false);
                        onDownload(copy);
                      }}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-white/85 transition-colors hover:bg-[#ffffff1f] hover:text-white"
                    >
                      <span className="flex-1 font-medium">{label}</span>
                      <span className="text-[10px] text-white/50">{note}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <ControlButton label={full ? "Exit full screen (f)" : "Full screen (f)"} onClick={toggleFullscreen}>
            {full ? <Minimize size={17} /> : <Maximize size={17} />}
          </ControlButton>
        </div>
      </div>
    </div>
  );
}

function ControlButton({
  label,
  pressed,
  onClick,
  children,
}: {
  label: string;
  /** For a toggle: lit gold while on. */
  pressed?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      className={cn(
        "flex h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-[#ffffff1f] sm:h-8 sm:w-8",
        pressed === false && "text-white/60 hover:text-white",
        pressed && "text-gold-bright"
      )}
    >
      {children}
    </button>
  );
}

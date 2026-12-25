"use client";

// 360° video. YouTube's embed can't be panned on our page in Safari or Chrome (its own site can), so
// this is our own WebGL viewer, playing the video from the video portal. YouTube is the fallback link.
// Starts from a still, like PortalVideo: public/images/video-posters/<slug>.jpg.

import { useCallback, useEffect, useRef, useState } from "react";

export type Version360 = {
  slug: string;
  youtubeId: string;
  label: string; // its narration language, shown on the button that switches to it
};

const PLAY_EVENT = "play-video-360";

// Text link that plays one version in the Video360 on the same page. Opening it in a new tab, or
// without JavaScript, goes to YouTube.
export function Video360Link({ version, className, children }: { version: Version360; className?: string; children: React.ReactNode }) {
  return (
    <a
      href={`https://www.youtube.com/watch?v=${version.youtubeId}`}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        window.dispatchEvent(new CustomEvent(PLAY_EVENT, { detail: version.slug }));
      }}
    >
      {children}
    </a>
  );
}

// The first version is the one the still and its play button start.
export default function Video360({ versions, title }: { versions: Version360[]; title: string }) {
  const [playing, setPlaying] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPlay = (e: Event) => {
      const slug = (e as CustomEvent<string>).detail;
      if (!versions.some((v) => v.slug === slug)) return;
      setPlaying(slug);
      box.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    };
    window.addEventListener(PLAY_EVENT, onPlay);
    return () => window.removeEventListener(PLAY_EVENT, onPlay);
  }, [versions]);

  const current = versions.find((v) => v.slug === playing);
  return (
    // Full screen is on this box, so it stays on when the version changes.
    <div ref={box} className="w-full h-full">
      {current ? (
        <Viewer
          key={current.slug}
          {...current}
          title={title}
          box={box}
          others={versions.filter((v) => v !== current)}
          onSwitch={setPlaying}
        />
      ) : (
        <Poster slug={versions[0].slug} title={title} onPlay={() => setPlaying(versions[0].slug)} />
      )}
    </div>
  );
}

function Poster({ slug, title, onPlay }: { slug: string; title: string; onPlay: () => void }) {
  return (
    <button
      type="button"
      onClick={onPlay}
      className="group relative block w-full h-full overflow-hidden"
      aria-label={`Play video: ${title}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`/images/video-posters/${slug}.jpg`}
        alt=""
        loading="lazy"
        decoding="async"
        className="absolute inset-0 w-full h-full object-cover"
      />
      <PlayIcon />
    </button>
  );
}

function PlayIcon() {
  return (
    <span
      aria-hidden="true"
      className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-accent-warm/90 group-hover:bg-accent-warm transition-colors"
    >
      <svg width="22" height="22" viewBox="0 0 10 10">
        <polygon points="2.5,1 9,5 2.5,9" fill="#fff" />
      </svg>
    </span>
  );
}

const VERTEX = `
attribute vec2 p;
varying vec2 v;
void main() { v = p; gl_Position = vec4(p, 0.0, 1.0); }`;

// One ray per pixel, looked up in the 2:1 (equirectangular) video frame.
const FRAGMENT = `
precision highp float;
varying vec2 v;
uniform sampler2D frame;
uniform vec2 scale;
uniform vec2 view;
void main() {
  vec3 d = normalize(vec3(v * scale, 1.0));
  float cp = cos(view.y), sp = sin(view.y);
  d = vec3(d.x, d.y * cp + d.z * sp, d.z * cp - d.y * sp);
  float lon = atan(d.x, d.z) + view.x;
  float lat = asin(clamp(d.y, -1.0, 1.0));
  gl_FragColor = texture2D(frame, vec2(fract(lon / 6.28318531 + 0.5), 0.5 - lat / 3.14159265));
}`;

const FOV = (80 * Math.PI) / 180; // horizontal
const MAX_PITCH = (85 * Math.PI) / 180;

function setupGl(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl", { alpha: false });
  if (!gl) return null;
  const program = gl.createProgram()!;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, "p");
  gl.vertexAttribPointer(gl.getAttribLocation(program, "p"), 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  const scale = gl.getUniformLocation(program, "scale");
  const view = gl.getUniformLocation(program, "view");

  return (video: HTMLVideoElement, yaw: number, pitch: number) => {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * ratio);
    const h = Math.round(canvas.clientHeight * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
    const sx = Math.tan(FOV / 2);
    gl.uniform2f(scale, sx, (sx * h) / w);
    gl.uniform2f(view, yaw, pitch);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

type ViewerProps = Version360 & {
  title: string;
  box: React.RefObject<HTMLDivElement | null>;
  others: Version360[];
  onSwitch: (slug: string) => void;
};

function Viewer({ slug, youtubeId, title, box, others, onSwitch }: ViewerProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const view = useRef({ yaw: 0, pitch: 0 });
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const retried = useRef(false);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [paused, setPaused] = useState(true);
  const [muted, setMuted] = useState(false);
  const [time, setTime] = useState({ now: 0, total: 0 });
  const [hint, setHint] = useState(true);
  const [canFullscreen, setCanFullscreen] = useState(false);

  const load = useCallback(
    async (from: number) => {
      const el = video.current;
      if (!el) return;
      try {
        const res = await fetch(`/api/video-360/${slug}`);
        if (!res.ok) throw new Error(String(res.status));
        el.src = ((await res.json()) as { url: string }).url;
        if (from) el.currentTime = from;
      } catch {
        setState("failed");
        return;
      }
      // If the browser won't start with sound after the wait, the play button is there.
      el.play().catch(() => {});
    },
    [slug]
  );

  useEffect(() => {
    setCanFullscreen(!!document.fullscreenEnabled);
    // The button that was pressed is gone, so keep the keyboard on the video.
    canvas.current?.focus({ preventScroll: true });
    load(0);
  }, [load]);

  useEffect(() => {
    const draw = canvas.current && setupGl(canvas.current);
    if (!draw) {
      setState("failed");
      return;
    }
    let raf = 0;
    const tick = () => {
      const el = video.current;
      if (el && el.readyState >= 2) draw(el, view.current.yaw, view.current.pitch);
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);

  const turn = (dx: number, dy: number) => {
    const perPixel = FOV / (canvas.current?.clientWidth || 1);
    view.current.yaw -= dx * perPixel;
    view.current.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, view.current.pitch + dy * perPixel));
    setHint(false);
  };

  const toggle = () => {
    const el = video.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => {});
    else el.pause();
  };

  if (state === "failed") {
    return (
      <div className="w-full h-full flex items-center justify-center p-4 text-center">
        <a
          href={`https://www.youtube.com/watch?v=${youtubeId}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-white underline"
        >
          Watch on YouTube / YouTubeで見る
        </a>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full overflow-hidden bg-neutral-900 text-white select-none">
      {/* Kept in the page at 1px: Safari stops updating a video that isn't displayed. */}
      <video
        ref={video}
        crossOrigin="anonymous"
        playsInline
        preload="auto"
        muted={muted}
        className="absolute top-0 left-0 w-px h-px opacity-0 pointer-events-none"
        onLoadedData={() => setState("ready")}
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(true)}
        onDurationChange={(e) => setTime({ now: e.currentTarget.currentTime, total: e.currentTarget.duration || 0 })}
        onTimeUpdate={(e) => setTime({ now: e.currentTarget.currentTime, total: e.currentTarget.duration || 0 })}
        onPlaying={() => {
          retried.current = false;
        }}
        onError={() => {
          // The link runs out after an hour: get a new one once and carry on from the same place.
          if (retried.current) return setState("failed");
          retried.current = true;
          load(video.current?.currentTime ?? 0);
        }}
      />
      <canvas
        ref={canvas}
        tabIndex={0}
        role="application"
        aria-label={`${title}. Drag or use the arrow keys to look around.`}
        className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing touch-none"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || d.id !== e.pointerId) return;
          turn(e.clientX - d.x, e.clientY - d.y);
          drag.current = { id: d.id, x: e.clientX, y: e.clientY };
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
        onKeyDown={(e) => {
          const step = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[e.key];
          if (step) turn(step[0], step[1]);
          else if (e.key === " ") toggle();
          else return;
          e.preventDefault();
        }}
      />
      {(state === "loading" || hint) && (
        <p className="absolute top-3 left-1/2 -translate-x-1/2 whitespace-nowrap bg-black/60 px-3 py-1 text-xs sm:text-sm pointer-events-none">
          {state === "loading" ? "Loading… 読み込み中" : "Drag to look around ドラッグで見回せます"}
        </p>
      )}
      {/* Only when the browser wouldn't start with sound by itself */}
      {state === "ready" && paused && time.now < 0.1 && (
        <button type="button" onClick={toggle} aria-label="Play" className="group absolute inset-0 w-full h-full">
          <PlayIcon />
        </button>
      )}
      <div className="absolute inset-x-0 bottom-0 flex items-center gap-1 sm:gap-2 px-1 sm:px-2 bg-gradient-to-t from-black/70 to-transparent text-xs">
        <Control label={paused ? "Play" : "Pause"} onClick={toggle}>
          {paused ? <path d="M7 4l13 8-13 8z" /> : <path d="M6 4h4v16H6zM14 4h4v16h-4z" />}
        </Control>
        <input
          type="range"
          aria-label="Position"
          min={0}
          max={time.total || 1}
          step={0.1}
          value={time.now}
          onChange={(e) => {
            if (video.current) video.current.currentTime = Number(e.target.value);
          }}
          className="flex-1 min-w-0 accent-accent-warm"
        />
        <span className="tabular-nums whitespace-nowrap">
          {clock(time.now)} / {clock(time.total)}
        </span>
        <Control label={muted ? "Unmute" : "Mute"} onClick={() => setMuted(!muted)}>
          <path d="M3 9v6h4l5 5V4L7 9z" />
          {muted ? (
            <path d="M15 9l6 6m0-6l-6 6" stroke="currentColor" strokeWidth="2" />
          ) : (
            <path d="M15 8a5 5 0 010 8M17.5 5a9 9 0 010 14" fill="none" stroke="currentColor" strokeWidth="2" />
          )}
        </Control>
        {others.map((v) => (
          <button
            key={v.slug}
            type="button"
            onClick={() => onSwitch(v.slug)}
            className="h-10 px-1 sm:px-2 shrink-0 whitespace-nowrap underline"
          >
            {v.label}
          </button>
        ))}
        {canFullscreen && (
          <Control
            label="Full screen"
            onClick={() => (document.fullscreenElement ? document.exitFullscreen() : box.current?.requestFullscreen())}
          >
            <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" strokeWidth="2" />
          </Control>
        )}
      </div>
    </div>
  );
}

function Control({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="flex items-center justify-center w-10 h-10 shrink-0">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        {children}
      </svg>
    </button>
  );
}

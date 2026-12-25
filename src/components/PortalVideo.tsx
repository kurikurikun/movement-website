"use client";

// Iframe stand-in for videos on the video portal (video.move-ment.co). Shows our own still from
// public/images/video-posters/<slug>.jpg and loads the player on click, because the portal's player
// shows a frame picked automatically. Any other src (YouTube) renders as a normal iframe.
// Drop-in replacement for <iframe>: add a still with every new portal video.

import { useState } from "react";

type Props = {
  src: string;
  title: string;
};

const ALLOW = "autoplay; fullscreen; picture-in-picture";

export default function PortalVideo({ src, title }: Props) {
  const [playing, setPlaying] = useState(false);
  const slug = src.match(/video\.move-ment\.co\/embed\/(\w+)/)?.[1];

  if (!slug || playing) {
    return (
      <iframe
        src={slug ? `${src}?autoplay=1` : src}
        className="w-full h-full"
        allow={ALLOW}
        allowFullScreen
        title={title}
      />
    );
  }

  return (
    <button
      type="button"
      onClick={() => setPlaying(true)}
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
      <span
        aria-hidden="true"
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-accent-warm/90 group-hover:bg-accent-warm transition-colors"
      >
        <svg width="22" height="22" viewBox="0 0 10 10">
          <polygon points="2.5,1 9,5 2.5,9" fill="#fff" />
        </svg>
      </span>
    </button>
  );
}

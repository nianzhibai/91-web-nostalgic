import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { PreviewState } from "@/types";

type Props = {
  src: string;
  state: PreviewState;
  onPlay: () => void;
  onEnded: () => void;
  onError: () => void;
};

// The card owns activation; the media element owns releasing its source on unmount.
export const PreviewVideo = forwardRef<HTMLVideoElement, Props>(
  function PreviewVideo(
    { src, state, onPlay, onEnded, onError },
    ref
  ) {
    const mediaRef = useRef<HTMLVideoElement>(null);
    const onErrorRef = useRef(onError);
    useEffect(() => {
      onErrorRef.current = onError;
    }, [onError]);
    useImperativeHandle(ref, () => mediaRef.current!, []);
    useEffect(() => {
      const media = mediaRef.current;
      if (!media) return;
      let cancelled = false;
      // React StrictMode may run cleanup and setup again on the same element.
      if (media.getAttribute("src") !== src) media.src = src;
      media.muted = true;
      // Autoplay policies (e.g. iOS Low Power Mode) can reject play() without
      // dispatching an error event; release the card so future touches recover.
      const playAttempt = media.play?.();
      if (playAttempt && typeof playAttempt.catch === "function") {
        playAttempt.catch(() => {
          if (!cancelled) onErrorRef.current();
        });
      }
      return () => {
        cancelled = true;
        media.pause();
        media.removeAttribute("src");
        media.load();
      };
    }, [src]);
    return (
      <video
        ref={mediaRef}
        className={`preview-video ${state === "playing" ? "is-visible" : ""}`}
        src={src}
        muted
        autoPlay
        playsInline
        preload="auto"
        onPlaying={onPlay}
        onEnded={onEnded}
        onError={onError}
        aria-hidden="true"
      />
    );
  }
);

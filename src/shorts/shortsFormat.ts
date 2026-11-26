import { clamp } from "./mediaBuffer";
import {
  measureOffsetWithinSlide,
  readShortsSlideTopWithinTrack,
} from "./useShortsSwipePager";

export function formatClock(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** 识别云盘缩写名称 */
export function getDriveShortName(source: string): string {
  const s = source.toLowerCase();
  if (s.includes("115")) return "115";
  if (s.includes("123")) return "123";
  if (s.includes("pikpak")) return "PikP";
  if (s.includes("移动") || s.includes("yun139")) return "移动";
  if (s.includes("quark") || s.includes("夸克")) return "Quak";
  if (s.includes("onedrive")) return "OD";
  if (s.includes("wopan") || s.includes("沃盘") || s.includes("联通")) return "联通网盘";
  if (s.includes("guangyapan") || s.includes("guangya") || s.includes("光鸭")) return "光鸭";
  if (s.includes("webdav") || s.includes("web dav")) return "WebDAV";
  if (s.includes("localstorage") || s.includes("本地")) return "本地";
  if (s.includes("spider") || s.includes("爬虫")) return "爬虫";
  return source.substring(0, 4);
}

export function getMediaErrorName(error: unknown) {
  if (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    typeof error.name === "string"
  ) {
    return error.name;
  }
  return "UnknownError";
}

export function adjacentShortsSlide(
  slide: HTMLElement | null,
  direction: -1 | 1
): HTMLElement | null {
  let cursor =
    direction > 0 ? slide?.nextElementSibling : slide?.previousElementSibling;
  while (cursor) {
    if (cursor instanceof HTMLElement && "shortsSlide" in cursor.dataset) {
      return cursor;
    }
    cursor =
      direction > 0 ? cursor.nextElementSibling : cursor.previousElementSibling;
  }
  return null;
}

export function measureOffsetWithinActiveSlide(
  root: HTMLElement | null,
  track: HTMLElement | null,
  activeIndex: number,
  usesDocumentScroll: boolean
): number {
  if (!root) return 0;
  const slide = root.querySelector<HTMLElement>(
    `[data-shorts-slide][data-index="${activeIndex}"]`
  );
  if (!slide) return 0;
  return clamp(
    measureOffsetWithinSlide({
      scrollTop: usesDocumentScroll ? window.scrollY : root.scrollTop,
      slideTop: track
        ? readShortsSlideTopWithinTrack(slide, track)
        : slide.offsetTop,
      viewportHeight: usesDocumentScroll ? window.innerHeight : root.clientHeight,
    }),
    -100_000,
    100_000
  );
}

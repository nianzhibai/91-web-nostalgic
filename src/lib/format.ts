export function formatCount(n: number | undefined): string {
  if (n === undefined || n === null) return "0";
  if (n < 1000) return String(n);
  if (n < 10000) return `${(n / 1000).toFixed(1)}k`;
  if (n < 1_000_000) return `${(n / 10000).toFixed(1)}w`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

/** Normalize the API's minute-based duration for video card time badges. */
export function formatVideoDuration(value: string): string {
  const match = /^(?:(\d+):)?(\d+):([0-5]\d)$/.exec(value);
  if (!match) return value;

  const totalSeconds = Number(match[1] ?? 0) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  if (!Number.isSafeInteger(totalSeconds)) return value;

  return [
    Math.floor(totalSeconds / 3600),
    Math.floor(totalSeconds / 60) % 60,
    totalSeconds % 60,
  ].map((part) => String(part).padStart(2, "0")).join(":");
}

const pad2 = (value: number) => String(value).padStart(2, "0");

/** Show recent events in relative time and older events by local calendar date. */
export function formatRecentTime(value: string | undefined, now = new Date()): string {
  if (!value || value.startsWith("0001-")) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  const elapsedMinutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (elapsedMinutes >= 0 && elapsedMinutes < 1) return "刚刚";
  if (elapsedMinutes >= 1 && elapsedMinutes < 60) return `${elapsedMinutes} 分钟前`;
  if (elapsedMinutes >= 60 && elapsedMinutes < 6 * 60) return `${Math.floor(elapsedMinutes / 60)} 小时前`;

  const clock = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  const startOfDay = (day: Date) => new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
  const dayDelta = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (dayDelta === 0) return `今天 ${clock}`;
  if (dayDelta === 1) return `昨天 ${clock}`;
  const monthDay = `${pad2(date.getMonth() + 1)}/${pad2(date.getDate())}`;
  if (date.getFullYear() === now.getFullYear()) return `${monthDay} ${clock}`;
  return `${date.getFullYear()}/${monthDay}`;
}

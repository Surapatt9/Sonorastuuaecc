const rel = new Intl.RelativeTimeFormat('th', { numeric: 'auto' });
const day = new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short' });
const year = new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
/** "5 นาทีที่ผ่านมา", "เมื่อวาน", and a date for anything older than a week */
export function ago(t: number, now = Date.now()): string {
  const s = (t - now) / 1000;
  if (s > -60) return 'เมื่อสักครู่';
  if (s > -3600) return rel.format(Math.round(s / 60), 'minute');
  if (s > -86400) return rel.format(Math.round(s / 3600), 'hour');
  if (s > -86400 * 7) return rel.format(Math.round(s / 86400), 'day');
  return new Date(t).getFullYear() === new Date(now).getFullYear() ? day.format(t) : year.format(t);
}

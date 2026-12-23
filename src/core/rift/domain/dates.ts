const calendar = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Warsaw",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export function eventDate(instant: string | Date) {
  const date = new Date(instant);
  if (!Number.isFinite(date.getTime())) throw new Error("Invalid event date");
  const parts = calendar.formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
export function dateRange(days: number, now = new Date()) {
  const to = eventDate(now);
  const start = new Date(`${to}T12:00:00Z`);
  start.setUTCDate(start.getUTCDate() - days + 1);
  return { from: start.toISOString().slice(0, 10), to };
}
export function displayTime(instant: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Warsaw",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(instant));
}

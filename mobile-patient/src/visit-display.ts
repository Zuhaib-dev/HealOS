import type { Visit } from "@healos/shared";

export const statusLabel = {
  PENDING: "Pending confirmation",
  CONFIRMED: "Confirmed",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};
export const visitType = {
  IN_PERSON: "In person",
  TELECONSULT: "Video consultation",
  EMERGENCY: "Emergency",
};

// Express returns clinic wall time. Never convert the slot to the phone's zone.
const calendar = new Intl.DateTimeFormat("en-IN", {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
export function clinicDate(date: string) {
  return calendar.format(new Date(date + "T00:00:00Z"));
}
export function clinicTime(value: string) {
  const hour = Number(value.slice(0, 2));
  return (
    String(hour % 12 || 12) + ":" + value.slice(3) + (hour < 12 ? " am" : " pm")
  );
}
export function slot(visit: Visit) {
  return (
    clinicTime(visit.timeSlot) +
    (visit.slotEndTime ? " – " + clinicTime(visit.slotEndTime) : "")
  );
}
export function doctor(visit: Visit) {
  if (!visit.doctorName) return "Clinician to be confirmed";
  return /^dr\.?\s/i.test(visit.doctorName)
    ? visit.doctorName
    : "Dr. " + visit.doctorName;
}

// Clinic wall times use India time. Leave identifying information out of shared calendars.
export function calendarEvent(
  visit: Pick<Visit, "date" | "timeSlot" | "slotEndTime">,
  now = new Date(),
) {
  const parse = (time: string) =>
    Date.parse(visit.date + "T" + time + ":00+05:30");
  const format = (date: Date) =>
    date.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const start = parse(visit.timeSlot);
  const end = visit.slotEndTime ? parse(visit.slotEndTime) : undefined;
  const stamp = format(new Date(start));
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//HealOS//Patient//EN",
    "BEGIN:VEVENT",
    "UID:" + stamp + "@appointments.healos",
    "DTSTAMP:" + format(now),
    "DTSTART:" + stamp,
    ...(end !== undefined && end > start
      ? ["DTEND:" + format(new Date(end))]
      : []),
    "SUMMARY:Appointment",
    "CLASS:PRIVATE",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

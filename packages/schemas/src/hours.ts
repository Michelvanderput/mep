import { z } from "zod";

export const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Gebruik HH:MM");
export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Gebruik JJJJ-MM-DD");

/**
 * Een tijdvak. Is de sluitingstijd vroeger dan de openingstijd, dan loopt het door tot de volgende dag
 * (18:00–01:00 is open van 18:00 tot 01:00 de nacht erna).
 */
export const slotSchema = z
  .object({ open: timeSchema, close: timeSchema })
  .refine((s) => s.close !== s.open, "Openen en sluiten kunnen niet op hetzelfde moment");
export type Slot = z.infer<typeof slotSchema>;

/** Loopt dit tijdvak door na middernacht? */
export const crossesMidnight = (s: Slot) => s.close < s.open;

/**
 * Controleert de tijdvakken van één dag: ze mogen elkaar niet overlappen en alleen het laatste
 * tijdvak mag na middernacht doorlopen. Geeft een Nederlandse melding of null.
 * (Gedeeld door de server en de beheer-app, zodat ze hetzelfde vinden.)
 */
export function validateDaySlots(slots: Slot[]): string | null {
  const sorted = [...slots].sort((a, b) => a.open.localeCompare(b.open));
  for (const [i, s] of sorted.entries()) {
    if (s.open === s.close) return "Openen en sluiten kunnen niet op hetzelfde moment";
    const next = sorted[i + 1];
    if (!next) continue;
    if (crossesMidnight(s))
      return "Alleen het laatste tijdvak van een dag mag na middernacht doorlopen";
    if (next.open < s.close) return "Tijdvakken mogen elkaar niet overlappen";
  }
  return null;
}

export const daySlotsSchema = z
  .array(slotSchema)
  .max(3)
  .superRefine((slots, ctx) => {
    const problem = validateDaySlots(slots);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

/** Index 0 = maandag … 6 = zondag. Elke dag heeft 0 (gesloten) tot 3 tijdvakken. */
export const weekScheduleSchema = z.array(daySlotsSchema).length(7);
export type WeekSchedule = z.infer<typeof weekScheduleSchema>;

export const HOURS_KINDS = ["venue", "kitchen"] as const;
export type HoursKind = (typeof HOURS_KINDS)[number];

export const exceptionInputSchema = z.object({
  date: dateSchema,
  closed: z.boolean(),
  slots: daySlotsSchema.default([]),
  reason: z.string().trim().max(120).optional(),
});
export type ExceptionInput = z.infer<typeof exceptionInputSchema>;

export interface HoursException {
  date: string;
  closed: boolean;
  slots: Slot[];
  reason?: string | null;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Lokale datum, weekdag (0 = maandag) en minuten sinds middernacht in een tijdzone. */
export function localParts(now: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: WEEKDAYS.indexOf(parts.weekday ?? "Mon"),
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

export interface OpenStatus {
  open: boolean;
  /** Korte Nederlandse tekst voor de ondernemer, bv. "Nu open · tot 22:00". Websites gebruiken `formatOpenStatus`. */
  label: string;
  /** Machineleesbare toestand, voor vertaalde weergave. */
  state: "open" | "opens_later" | "closed" | "closed_today";
  /** Sluitingstijd (bij `open`) of openingstijd (bij `opens_later`), HH:MM. */
  time?: string;
  todaySlots: Slot[];
  exception: HoursException | null;
}

const shiftDate = (date: string, days: number) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/**
 * Bepaalt of een zaak nu open is. Uitzonderingen gaan voor het weekschema. Een tijdvak dat na
 * middernacht doorloopt (18:00–01:00) telt ook voor de nacht erna.
 */
export function computeOpenStatus(input: {
  schedule: WeekSchedule;
  exceptions: HoursException[];
  now: Date;
  timeZone: string;
}): OpenStatus {
  const { date, weekday, minutes } = localParts(input.now, input.timeZone);
  const slotsOn = (d: string, wd: number): Slot[] => {
    const ex = input.exceptions.find((e) => e.date === d);
    return ex ? (ex.closed ? [] : ex.slots) : (input.schedule[wd] ?? []);
  };
  const exception = input.exceptions.find((e) => e.date === date) ?? null;
  const todaySlots = slotsOn(date, weekday);
  const yesterdaySlots = slotsOn(shiftDate(date, -1), (weekday + 6) % 7);

  // Nog open van gisteravond?
  const spill = yesterdaySlots.find((s) => crossesMidnight(s) && minutes < toMinutes(s.close));
  if (spill)
    return {
      open: true,
      state: "open",
      time: spill.close,
      label: `Nu open · tot ${spill.close}`,
      todaySlots,
      exception,
    };

  const current = todaySlots.find(
    (s) => toMinutes(s.open) <= minutes && (crossesMidnight(s) || minutes < toMinutes(s.close)),
  );
  if (current)
    return {
      open: true,
      state: "open",
      time: current.close,
      label: `Nu open · tot ${current.close}`,
      todaySlots,
      exception,
    };

  const next = [...todaySlots]
    .sort((a, b) => a.open.localeCompare(b.open))
    .find((s) => toMinutes(s.open) > minutes);
  if (next)
    return {
      open: false,
      state: "opens_later",
      time: next.open,
      label: `Nu gesloten · opent ${next.open}`,
      todaySlots,
      exception,
    };
  return {
    open: false,
    state: todaySlots.length === 0 ? "closed_today" : "closed",
    label: todaySlots.length === 0 ? "Vandaag gesloten" : "Nu gesloten",
    todaySlots,
    exception,
  };
}

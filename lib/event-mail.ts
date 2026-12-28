// Emails and bell notifications for calendar events. Server-only (uses the service key).
import { createAdminClient } from "@/lib/supabase/admin";
import { emailConfigured, eventEmail, eventResponseEmail, sendEmail, type EventMailInfo } from "@/lib/email";
import { notify } from "@/lib/notifications";

import * as nextServer from "next/server";

/** Run slow work (sending emails) after the response has gone out, so saving never waits for it. */
export function defer(work: () => Promise<unknown>): void {
  const after = (nextServer as unknown as { after?: (fn: () => Promise<unknown>) => void }).after;
  if (typeof after === "function") after(work);
  else void work();
}

export type EventLike = {
  id?: string;
  title: string;
  kind: string;
  starts_at: string;
  ends_at: string | null;
  all_day: boolean;
  location: string | null;
  notes: string | null;
};

const KIND_LABEL: Record<string, string> = { meeting: "Meeting", event: "Event", deadline: "Deadline", other: "Event" };

/** Emails show times in this zone (set EVENT_TIMEZONE in .env.local to change it). */
const zone = () => process.env.EVENT_TIMEZONE || "Africa/Cairo";

const day = (d: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(d);
const clock = (d: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(d);

/** "Tuesday, November 3, 2026 · 2:00 PM – 3:00 PM (GMT+2)" */
export function whenLabel(e: Pick<EventLike, "starts_at" | "ends_at" | "all_day">): string {
  if (e.all_day) return `${day(new Date(`${e.starts_at.slice(0, 10)}T12:00:00Z`), "UTC")} · All day`;
  const tz = zone();
  const s = new Date(e.starts_at);
  const zoneName =
    new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" }).formatToParts(s).find((p) => p.type === "timeZoneName")?.value ?? tz;
  const range = e.ends_at ? `${clock(s, tz)} – ${clock(new Date(e.ends_at), tz)}` : clock(s, tz);
  return `${day(s, tz)} · ${range} (${zoneName})`;
}

export function mailInfo(e: EventLike): EventMailInfo {
  return { title: e.title, kindLabel: KIND_LABEL[e.kind] ?? "Event", when: whenLabel(e), location: e.location, notes: e.notes };
}

/** True when something the startup cares about changed (so they need to confirm again). */
export function detailsChanged(before: EventLike, after: EventLike): boolean {
  const norm = (e: EventLike) =>
    JSON.stringify([e.title, e.kind, new Date(e.starts_at).getTime(), e.ends_at ? new Date(e.ends_at).getTime() : null, e.all_day, e.location ?? "", e.notes ?? ""]);
  return norm(before) !== norm(after);
}

async function startupLogins(startupId: string): Promise<{ id: string; email: string }[]> {
  const { data } = await createAdminClient().from("profiles").select("id, email").eq("role", "startup").eq("active", true).eq("startup_id", startupId);
  return (data ?? []).filter((p) => !!p.email) as { id: string; email: string }[];
}

/** Tell the startup (email and bell) that an event was added, changed or cancelled. Never throws. */
export async function announceEvent(kind: "created" | "updated" | "cancelled", event: EventLike, startupId: string): Promise<void> {
  try {
    const logins = await startupLogins(startupId);
    if (!logins.length) return;
    const info = mailInfo(event);
    const label = info.kindLabel.toLowerCase();

    await notify(logins.map((l) => l.id), {
      type: `event_${kind}`,
      title: kind === "created" ? `New ${label}: ${event.title}` : kind === "updated" ? `Updated: ${event.title}` : `Cancelled: ${event.title}`,
      body: info.when,
      link: "/calendar",
      startupId,
    });

    if (emailConfigured()) {
      const mail = eventEmail(kind, info);
      await Promise.all(logins.map((l) => sendEmail(l.email, mail.subject, mail.html, mail.text)));
    }
  } catch (e) {
    if (process.env.NODE_ENV !== "production") console.error("[event-mail] could not announce event:", e);
  }
}

/** Tell the team (bell) and the event's creator (email) how the startup answered. Never throws. */
export async function announceResponse(args: {
  event: EventLike; startupId: string; startupName: string; createdBy: string | null;
  response: "confirmed" | "declined" | "change_requested"; proposedAt: string | null; note: string | null;
}): Promise<void> {
  try {
    const admin = createAdminClient();
    const info = mailInfo(args.event);
    const proposed = args.proposedAt ? whenLabel({ starts_at: args.proposedAt, ends_at: null, all_day: false }) : null;

    const [{ data: admins }, { data: team }] = await Promise.all([
      admin.from("profiles").select("id, email").eq("role", "admin").eq("active", true),
      admin.from("employee_startups").select("employee_id").eq("startup_id", args.startupId),
    ]);
    const teamIds = (team ?? []).map((t) => t.employee_id as string);
    const { data: employees } = teamIds.length
      ? await admin.from("profiles").select("id, email").in("id", teamIds).eq("active", true)
      : { data: [] as { id: string; email: string }[] };
    const { data: creator } = args.createdBy ? await admin.from("profiles").select("id, email, active").eq("id", args.createdBy).maybeSingle() : { data: null };

    const ids = [...new Set([...(admins ?? []).map((a) => a.id as string), ...(employees ?? []).map((a) => a.id as string), ...(creator?.active ? [creator.id as string] : [])])];
    const title =
      args.response === "confirmed" ? `${args.startupName} confirmed “${args.event.title}”`
      : args.response === "declined" ? `${args.startupName} can't make “${args.event.title}”`
      : `${args.startupName} asked to move “${args.event.title}”`;
    const body = [proposed ? `Suggested: ${proposed}` : "", args.note ?? ""].filter(Boolean).join(" · ") || info.when;
    await notify(ids, { type: `event_${args.response}`, title, body, link: "/calendar", startupId: args.startupId });

    if (emailConfigured() && creator?.active && creator.email) {
      const mail = eventResponseEmail({ startup: args.startupName, response: args.response, event: info, proposed, note: args.note });
      await sendEmail(creator.email as string, mail.subject, mail.html, mail.text);
    }
  } catch (e) {
    if (process.env.NODE_ENV !== "production") console.error("[event-mail] could not announce response:", e);
  }
}

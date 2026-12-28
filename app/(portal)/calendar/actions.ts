"use server";

import { revalidatePath } from "next/cache";
import { requireProfile, requireRole } from "@/lib/auth";
import { getSelectedStartup, listStartups } from "@/lib/startups";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { announceEvent, announceResponse, defer, detailsChanged, type EventLike } from "@/lib/event-mail";

export type EventState = { error?: string; ok?: number };

const KINDS = ["meeting", "event", "deadline", "other"];

// Writes go through the logged-in person's own session, so the database rules
// (admin, or an employee assigned to the startup) are the final word on who may change what.

export async function saveEvent(_prev: EventState, formData: FormData): Promise<EventState> {
  const profile = await requireRole(["admin", "employee"]);
  const supabase = await createClient();

  const id = String(formData.get("id") ?? "");
  const title = String(formData.get("title") ?? "").trim().replace(/\s+/g, " ");
  const kind = String(formData.get("kind") ?? "meeting");
  const allDay = formData.get("allDay") === "on";
  const startsAt = new Date(String(formData.get("startsAt") ?? ""));
  const endsRaw = String(formData.get("endsAt") ?? "");
  const endsAt = endsRaw ? new Date(endsRaw) : null;
  const location = String(formData.get("location") ?? "").trim();
  const notes = String(formData.get("notes") ?? "").trim();

  if (!title || title.length > 120) return { error: "Please give the event a title (up to 120 characters)." };
  if (!KINDS.includes(kind)) return { error: "Please choose a type." };
  if (isNaN(startsAt.getTime())) return { error: "Please choose a valid date." };
  if (endsAt && isNaN(endsAt.getTime())) return { error: "The end time isn't valid." };
  if (endsAt && endsAt < startsAt) return { error: "The end must be after the start." };
  if (location.length > 300) return { error: "The location or link is too long (up to 300 characters)." };
  if (notes.length > 2000) return { error: "The notes are too long (up to 2000 characters)." };

  const row = {
    title, kind, all_day: allDay,
    starts_at: startsAt.toISOString(),
    ends_at: allDay ? null : endsAt?.toISOString() ?? null,
    location: location || null,
    notes: notes || null,
    updated_at: new Date().toISOString(),
  };
  const after: EventLike = { title, kind, all_day: allDay, starts_at: row.starts_at, ends_at: row.ends_at, location: row.location, notes: row.notes };

  if (id) {
    const { data: before } = await supabase.from("calendar_events").select("*").eq("id", id).maybeSingle();
    if (!before) return { error: "The event could not be saved. You may not have access to it." };

    // If the details changed, the startup has to confirm again (only when 015_event_rsvp.sql has been run).
    const changed = detailsChanged(before as EventLike, after);
    const reset = changed && "rsvp" in before
      ? { rsvp: "pending", rsvp_note: null, rsvp_proposed_at: null, rsvp_by: null, rsvp_at: null }
      : {};
    const { error, data } = await supabase.from("calendar_events").update({ ...row, ...reset }).eq("id", id).select("id");
    if (error || !data?.length) return { error: "The event could not be saved. You may not have access to it." };

    if (changed) defer(() => announceEvent("updated", after, before.startup_id as string));
  } else {
    const startup = await getSelectedStartup();
    if (!startup) return { error: "Choose a startup first." };
    const { error } = await supabase
      .from("calendar_events")
      .insert({ ...row, startup_id: startup.id, created_by: profile.id });
    if (error) return { error: "The event could not be saved. Has 006_calendar.sql been run in Supabase?" };

    defer(() => announceEvent("created", after, startup.id));
  }

  revalidatePath("/calendar");
  return { ok: Date.now() };
}

export async function deleteEvent(id: string): Promise<EventState> {
  await requireRole(["admin", "employee"]);
  const supabase = await createClient();
  const { data: before } = await supabase.from("calendar_events").select("*").eq("id", id).maybeSingle();
  const { error } = await supabase.from("calendar_events").delete().eq("id", id);
  if (error) return { error: "The event could not be deleted." };

  if (before) defer(() => announceEvent("cancelled", before as EventLike, before.startup_id as string));
  revalidatePath("/calendar");
  return { ok: Date.now() };
}

/**
 * The startup's answer to an event: confirm, decline, or ask for another date.
 * The startup can't write to the table itself, so the server checks they may open the event
 * (through their own session) and then saves the answer with the service key.
 */
export async function respondToEvent(
  eventId: string,
  response: "confirmed" | "declined" | "change_requested",
  extra: { proposedAt?: string; note?: string } = {}
): Promise<EventState> {
  const profile = await requireProfile();
  if (profile.role !== "startup") return { error: "Only the startup answers invitations." };
  if (!["confirmed", "declined", "change_requested"].includes(response)) return { error: "Invalid answer." };

  const note = (extra.note ?? "").trim().slice(0, 1000);
  let proposed: string | null = null;
  if (response === "change_requested") {
    const d = new Date(extra.proposedAt ?? "");
    if (isNaN(d.getTime())) return { error: "Please choose the date and time you'd prefer." };
    if (d.getTime() < Date.now() - 60_000) return { error: "That date is in the past." };
    proposed = d.toISOString();
  }

  // Read through the startup's own session: they can only answer events on their own calendar.
  const supabase = await createClient();
  const { data: event } = await supabase.from("calendar_events").select("*").eq("id", eventId).maybeSingle();
  if (!event) return { error: "That event isn't available." };
  if (!("rsvp" in event)) return { error: "Answers aren't set up yet. An admin needs to run 015_event_rsvp.sql." };

  const { error } = await createAdminClient()
    .from("calendar_events")
    .update({
      rsvp: response,
      rsvp_note: note || null,
      rsvp_proposed_at: proposed,
      rsvp_by: profile.id,
      rsvp_at: new Date().toISOString(),
    })
    .eq("id", eventId);
  if (error) return { error: "Your answer could not be saved. Please try again." };

  const startup = (await listStartups()).find((s) => s.id === event.startup_id);
  defer(() =>
    announceResponse({
      event: event as EventLike,
      startupId: event.startup_id as string,
      startupName: startup?.name ?? profile.full_name ?? "The startup",
      createdBy: (event.created_by as string | null) ?? null,
      response,
      proposedAt: proposed,
      note: note || null,
    })
  );

  revalidatePath("/calendar");
  return { ok: Date.now() };
}

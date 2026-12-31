"use server";

import { requireProfile } from "@/lib/auth";
import { emailConfigured, sendEmail, ticketEmail } from "@/lib/email";

export type TicketState = { error?: string; ok?: number };

const MAX_IMAGES = 3;
const MAX_TOTAL_BYTES = 4 * 1024 * 1024; // stays under Vercel's 4.5 MB request limit
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

// A gentle brake against floods: 5 tickets per person per 10 minutes (per server instance).
const recent = new Map<string, number[]>();

const text = (v: FormDataEntryValue | null, max: number) => String(v ?? "").replace(/\r\n/g, "\n").trim().slice(0, max);

export async function sendTicket(_prev: TicketState, formData: FormData): Promise<TicketState> {
  const profile = await requireProfile();

  // Where tickets go is a setting (TICKET_EMAIL in Vercel / .env.local), so it can change without touching the code.
  const to = process.env.TICKET_EMAIL;
  if (!to || !emailConfigured()) return { error: "Reporting isn't set up yet, so the ticket could not be sent." };

  const title = text(formData.get("title"), 120);
  const details = text(formData.get("details"), 3000);
  const steps = text(formData.get("steps"), 3000);
  if (title.length < 3) return { error: "Please give the problem a short title." };
  if (details.length < 10) return { error: "Please describe what you found (at least a sentence)." };
  if (steps.length < 10) return { error: "Please write the steps you took, so the problem can be reproduced." };

  const files = formData.getAll("images").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length > MAX_IMAGES) return { error: `You can attach up to ${MAX_IMAGES} screenshots.` };
  if (files.some((f) => !IMAGE_TYPES.has(f.type))) return { error: "Screenshots must be PNG, JPG, WEBP or GIF images." };
  if (files.reduce((n, f) => n + f.size, 0) > MAX_TOTAL_BYTES) return { error: "The screenshots are too large (4 MB in total). Try fewer or smaller ones." };

  const now = Date.now();
  const mine = (recent.get(profile.id) ?? []).filter((t) => now - t < 10 * 60_000);
  if (mine.length >= 5) return { error: "You've sent several tickets just now. Please wait a few minutes." };

  const attachments = await Promise.all(
    files.map(async (f, i) => ({
      filename: f.name.replace(/[^\w.\- ]+/g, "_").slice(0, 80) || `screenshot-${i + 1}`,
      content: Buffer.from(await f.arrayBuffer()).toString("base64"),
    }))
  );

  const mail = ticketEmail({
    title, details, steps, images: attachments.length,
    reporter: profile.full_name ?? profile.username,
    role: profile.is_super ? "super admin" : profile.role,
    email: profile.email,
    page: text(formData.get("page"), 300),
    browser: text(formData.get("browser"), 300),
    screen: text(formData.get("screen"), 60),
  });
  const sent = await sendEmail(to, mail.subject, mail.html, mail.text, { replyTo: profile.email, attachments });
  if (!sent.ok) return { error: `The ticket could not be sent (${sent.error}). Please try again in a moment.` };

  recent.set(profile.id, [...mine, now]);
  return { ok: Date.now() };
}

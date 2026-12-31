/**
 * Sends email through Resend (https://resend.com) using plain fetch, so there is nothing to install.
 *
 * Settings (in .env.local):
 *   RESEND_API_KEY   the API key from the Resend dashboard
 *   EMAIL_FROM       e.g.  Offradius <portal@yourdomain.com>
 *                    (until a domain is verified in Resend, use the default below: it only
 *                    delivers to the email address that owns the Resend account)
 *   SITE_URL         the address of this portal, used for the "Sign in" button
 *                    e.g. http://localhost:3000 while testing, https://portal.yourdomain.com later
 */

const DEFAULT_FROM = "Offradius <onboarding@resend.dev>";

export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY);
}

export type SendResult = { ok: true } | { ok: false; error: string };

export type EmailExtras = { replyTo?: string; attachments?: { filename: string; content: string }[] };

export async function sendEmail(to: string, subject: string, html: string, text: string, extra: EmailExtras = {}): Promise<SendResult> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { ok: false, error: "Email sending isn't set up yet." };

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || DEFAULT_FROM, to: [to], subject, html, text,
        ...(extra.replyTo ? { reply_to: extra.replyTo } : {}),
        ...(extra.attachments?.length ? { attachments: extra.attachments } : {}),
      }),
      cache: "no-store",
    });
    if (res.ok) return { ok: true };

    let message = `Email service answered ${res.status}.`;
    try {
      const body = (await res.json()) as { message?: string };
      if (body?.message) message = body.message;
    } catch {
      /* keep the generic message */
    }
    if (process.env.NODE_ENV !== "production") console.error("[email] Resend error:", res.status, message);
    return { ok: false, error: message };
  } catch (e) {
    if (process.env.NODE_ENV !== "production") console.error("[email] could not reach Resend:", e);
    return { ok: false, error: "Could not reach the email service." };
  }
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function signInUrl(): string {
  const base = (process.env.SITE_URL || "http://localhost:3000").replace(/\/+$/, "");
  return `${base}/login`;
}

/** The welcome email with a startup's first login. */
export function loginDetailsEmail(args: { startup: string; username: string; password: string; reset?: boolean }) {
  const url = signInUrl();
  const subject = args.reset ? `Your Offradius password was reset` : `Your Offradius portal login`;
  const heading = args.reset ? `Your password was reset` : `Welcome, ${args.startup}`;
  const intro = args.reset
    ? `An Offradius admin reset the password for ${args.startup}. Your old password no longer works. Use the details below to sign in.`
    : `Your Offradius portal is ready. Use the details below to sign in.`;

  const text = [
    args.reset ? `Your Offradius password was reset.` : `Welcome to Offradius, ${args.startup}!`,
    ``,
    args.reset ? `Your old password no longer works. Sign in here: ${url}` : `Your portal is ready. Sign in here: ${url}`,
    ``,
    `Username: ${args.username}`,
    `Temporary password: ${args.password}`,
    ``,
    `You'll be asked to choose your own password the first time you sign in.`,
    `If you weren't expecting this email, you can ignore it.`,
  ].join("\n");

  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:#ebe8e1;font-family:'Inter Tight','Helvetica Neue',Segoe UI,Helvetica,Arial,sans-serif;color:#1f1e1c;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ebe8e1;padding:32px 16px;">
  <tr><td align="center">
    <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:20px;overflow:hidden;">
      <tr><td style="background:#1f1e1c;padding:28px 36px;">
        <span style="font-size:24px;font-weight:500;letter-spacing:-0.03em;color:#f4f2ee;">offradius</span>
        <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#d6d0c6;margin-left:6px;"></span>
      </td></tr>
      <tr><td style="padding:36px 36px 8px;">
        <h1 style="margin:0 0 10px;font-size:24px;letter-spacing:-0.02em;">${esc(heading)}</h1>
        <p style="margin:0 0 22px;font-size:15.5px;line-height:1.6;color:#55524c;">
          ${esc(intro)}
        </p>
      </td></tr>
      <tr><td style="padding:0 36px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f2ee;border-radius:14px;">
          <tr><td style="padding:18px 22px 6px;font-size:12.5px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#6f6b64;">Username</td></tr>
          <tr><td style="padding:0 22px 14px;font-size:18px;font-weight:700;font-family:Consolas,Menlo,monospace;">${esc(args.username)}</td></tr>
          <tr><td style="padding:6px 22px 6px;font-size:12.5px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#6f6b64;">Temporary password</td></tr>
          <tr><td style="padding:0 22px 18px;font-size:18px;font-weight:700;font-family:Consolas,Menlo,monospace;">${esc(args.password)}</td></tr>
        </table>
      </td></tr>
      <tr><td style="padding:26px 36px 8px;" align="left">
        <a href="${esc(url)}" style="display:inline-block;background:#2c2a27;color:#ffffff;text-decoration:none;font-weight:700;font-size:15.5px;padding:14px 30px;border-radius:999px;letter-spacing:0.01em;">Sign in to your portal</a>
      </td></tr>
      <tr><td style="padding:18px 36px 34px;">
        <p style="margin:0 0 8px;font-size:14px;line-height:1.6;color:#55524c;">
          For your security you&rsquo;ll be asked to choose your own password the first time you sign in.
        </p>
        <p style="margin:0;font-size:13px;line-height:1.6;color:#8f8a81;">
          If you weren&rsquo;t expecting this email, you can safely ignore it.
        </p>
      </td></tr>
    </table>
    <p style="margin:18px 0 0;font-size:12px;color:#8f8a81;">&copy; Offradius</p>
  </td></tr>
</table>
</body></html>`;

  return { subject, html, text };
}

/* ------------------------------------------------------------------ calendar emails */

export type EventMailInfo = {
  title: string;
  kindLabel: string; // "Meeting", "Event", ...
  when: string; // e.g. "Tuesday, 3 November 2026 · 2:00 PM – 3:00 PM (GMT+2)"
  location: string | null;
  notes: string | null;
};

export function portalUrl(path = ""): string {
  const base = (process.env.SITE_URL || "http://localhost:3000").replace(/\/+$/, "");
  return `${base}${path}`;
}

const isUrl = (s: string) => /^https?:\/\/\S+$/i.test(s);

/** The shared look of the calendar emails: navy header, white card, one teal button. */
function eventShell(args: { heading: string; intro: string; accent: string; event: EventMailInfo; whenLabel?: string; strike?: boolean; buttonLabel?: string; buttonUrl?: string; footnote?: string }) {
  const { event: e } = args;
  const row = (label: string, value: string, link?: boolean) =>
    `<tr><td style="padding:12px 22px 2px;font-size:12.5px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#6f6b64;">${esc(label)}</td></tr>
     <tr><td style="padding:0 22px 8px;font-size:16px;line-height:1.5;color:#1f1e1c;">${
       link ? `<a href="${esc(value)}" style="color:#2c2a27;word-break:break-all;">${esc(value)}</a>` : esc(value)
     }</td></tr>`;

  const details = [
    row(args.whenLabel ?? "When", e.when),
    e.location ? row("Where", e.location, isUrl(e.location)) : "",
    e.notes ? row("Notes", e.notes) : "",
  ].join("");

  return `<!doctype html>
<html><body style="margin:0;padding:0;background:#ebe8e1;font-family:'Inter Tight','Helvetica Neue',Segoe UI,Helvetica,Arial,sans-serif;color:#1f1e1c;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ebe8e1;padding:32px 16px;">
  <tr><td align="center">
    <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:20px;overflow:hidden;">
      <tr><td style="background:#1f1e1c;padding:28px 36px;">
        <span style="font-size:24px;font-weight:500;letter-spacing:-0.03em;color:#f4f2ee;">offradius</span>
        <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#d6d0c6;margin-left:6px;"></span>
      </td></tr>
      <tr><td style="padding:34px 36px 6px;">
        <span style="display:inline-block;padding:4px 12px;border-radius:999px;background:${args.accent};color:#ffffff;font-size:12px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;">${esc(e.kindLabel)}</span>
        <h1 style="margin:14px 0 10px;font-size:24px;letter-spacing:-0.02em;${args.strike ? "text-decoration:line-through;color:#6f6b64;" : ""}">${esc(e.title)}</h1>
        <p style="margin:0 0 20px;font-size:15.5px;line-height:1.6;color:#55524c;">${esc(args.intro)}</p>
      </td></tr>
      <tr><td style="padding:0 36px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f2ee;border-radius:14px;padding:6px 0;">
          ${details}
        </table>
      </td></tr>
      ${
        args.buttonUrl
          ? `<tr><td style="padding:26px 36px 8px;" align="left">
        <a href="${esc(args.buttonUrl)}" style="display:inline-block;background:#2c2a27;color:#ffffff;text-decoration:none;font-weight:700;font-size:15.5px;padding:14px 30px;border-radius:999px;">${esc(args.buttonLabel ?? "Open the portal")}</a>
      </td></tr>`
          : ""
      }
      <tr><td style="padding:18px 36px 34px;">
        <p style="margin:0;font-size:13px;line-height:1.6;color:#8f8a81;">${esc(args.footnote ?? "You're receiving this because an Offradius team member added it to your calendar.")}</p>
      </td></tr>
    </table>
    <p style="margin:18px 0 0;font-size:12px;color:#8f8a81;">&copy; Offradius</p>
  </td></tr>
</table>
</body></html>`;
}

const plainDetails = (e: EventMailInfo) =>
  [`${e.kindLabel}: ${e.title}`, `When: ${e.when}`, e.location ? `Where: ${e.location}` : "", e.notes ? `Notes: ${e.notes}` : ""].filter(Boolean).join("\n");

/** Sent to a startup when an event is added, changed or cancelled. */
export function eventEmail(kind: "created" | "updated" | "cancelled", event: EventMailInfo) {
  const url = portalUrl("/calendar");
  const copy = {
    created: {
      subject: `New ${event.kindLabel.toLowerCase()}: ${event.title}`,
      heading: "New",
      intro: "Offradius has added this to your calendar. Please open the portal and confirm that it works for you.",
      accent: "#2c2a27",
      button: "Review and respond",
    },
    updated: {
      subject: `Updated: ${event.title}`,
      heading: "Updated",
      intro: "The details of this have changed. Here is the new version. Please open the portal and confirm it again.",
      accent: "#b08a3e",
      button: "Review and respond",
    },
    cancelled: {
      subject: `Cancelled: ${event.title}`,
      heading: "Cancelled",
      intro: "This has been cancelled. It has been removed from your calendar.",
      accent: "#a8402f",
      button: undefined,
    },
  }[kind];

  const text = [
    copy.subject,
    ``,
    copy.intro,
    ``,
    plainDetails(event),
    ``,
    kind === "cancelled" ? "" : `Respond here: ${url}`,
  ].join("\n").trim();

  const html = eventShell({
    heading: copy.heading,
    intro: copy.intro,
    accent: copy.accent,
    event,
    strike: kind === "cancelled",
    buttonLabel: copy.button,
    buttonUrl: copy.button ? url : undefined,
  });
  return { subject: copy.subject, html, text };
}

/** Sent to the event's creator when the startup confirms, declines or asks for another date. */
export function eventResponseEmail(args: { startup: string; response: "confirmed" | "declined" | "change_requested"; event: EventMailInfo; proposed?: string | null; note?: string | null }) {
  const { startup, response, event } = args;
  const verb =
    response === "confirmed" ? "confirmed" : response === "declined" ? "can't make it to" : "asked to move";
  const subject =
    response === "confirmed" ? `${startup} confirmed: ${event.title}`
    : response === "declined" ? `${startup} declined: ${event.title}`
    : `${startup} asked for another date: ${event.title}`;
  const extra = [
    args.proposed ? `Suggested new time: ${args.proposed}` : "",
    args.note ? `Their note: ${args.note}` : "",
  ].filter(Boolean);

  const intro = `${startup} ${verb} “${event.title}”.${extra.length ? " " + extra.join(" ") : ""}`;
  const text = [subject, ``, intro, ``, plainDetails(event), ``, `Open the calendar: ${portalUrl("/calendar")}`].join("\n");
  const html = eventShell({
    heading: "Response",
    intro,
    accent: response === "confirmed" ? "#5e7d5a" : response === "declined" ? "#a8402f" : "#b08a3e",
    event,
    buttonLabel: "Open the calendar",
    buttonUrl: portalUrl("/calendar"),
    footnote: "You're receiving this because you created this event.",
  });
  return { subject, html, text };
}

/** Sent to a startup when staff ask for an extra document. */
export function documentRequestEmail(args: { name: string; month: string; due: string; by: string }) {
  const subject = `Document requested: ${args.name}`;
  const info: EventMailInfo = { title: args.name, kindLabel: "Document request", when: args.due, location: null, notes: `For ${args.month}. Requested by ${args.by}.` };
  const url = portalUrl("/financial");
  const html = eventShell({
    heading: subject,
    intro: `${args.by} has asked you to upload an extra document for ${args.month}.`,
    accent: "#2c2a27",
    event: info,
    whenLabel: "Due",
    buttonLabel: "Upload it now",
    buttonUrl: url,
    footnote: "You're receiving this because an Offradius team member requested a document from you.",
  });
  const text = `${args.by} has asked you to upload an extra document for ${args.month}.\n\n${args.name}\nDue: ${args.due}\n\nUpload it here: ${url}`;
  return { subject, html, text };
}

/** Sent to a startup when its request changes status (or is renamed). */
export function requestUpdateEmail(args: { title: string; statusLabel: string; note?: string | null; intro: string }) {
  const subject = `Your request: ${args.title} (${args.statusLabel})`;
  const info: EventMailInfo = { title: args.title, kindLabel: "Request", when: args.statusLabel, location: null, notes: args.note ?? null };
  const url = portalUrl("/tasks");
  const html = eventShell({
    heading: subject,
    intro: args.intro,
    accent: "#2c2a27",
    event: info,
    whenLabel: "Status",
    buttonLabel: "View your request",
    buttonUrl: url,
    footnote: "You're receiving this because you sent a request to Offradius.",
  });
  const text = `${args.intro}\n\n${args.title}\nStatus: ${args.statusLabel}${args.note ? `\n${args.note}` : ""}\n\nView it here: ${url}`;
  return { subject, html, text };
}

/** Sent to a startup when a phase of its milestones is complete or confirmed. */
export function phaseEmail(args: { phase: string; statusLabel: string; intro: string; due?: string | null; nextPhase?: string | null }) {
  const subject = `${args.phase}: ${args.statusLabel}`;
  const info: EventMailInfo = {
    title: args.phase, kindLabel: "Milestone", when: args.statusLabel, location: null,
    notes: [args.due ? `Equity expected by ${args.due}.` : "", args.nextPhase ? `Next phase: ${args.nextPhase}.` : ""].filter(Boolean).join(" ") || null,
  };
  const url = portalUrl("/equity");
  const html = eventShell({
    heading: subject, intro: args.intro, accent: "#2c2a27", event: info, whenLabel: "Status",
    buttonLabel: "View your milestones", buttonUrl: url,
    footnote: "You're receiving this because you're part of this startup's Offradius portal.",
  });
  const text = `${args.intro}\n\n${args.phase}\nStatus: ${args.statusLabel}${info.notes ? `\n${info.notes}` : ""}\n\nView it here: ${url}`;
  return { subject, html, text };
}

/** Sent to Offradius staff when a startup uploads a document or comments on one. */
export function staffNoticeEmail(args: { area: "Financial" | "Legal"; subject: string; title: string; intro: string; startup: string; note?: string | null; path: string }) {
  const url = portalUrl(args.path);
  const info: EventMailInfo = { title: args.title, kindLabel: args.area, when: args.startup, location: null, notes: args.note ?? null };
  const html = eventShell({
    heading: args.subject,
    intro: args.intro,
    accent: "#2c2a27",
    event: info,
    whenLabel: "Startup",
    buttonLabel: "Open in the portal",
    buttonUrl: url,
    footnote: "You're receiving this because you're on the Offradius team for this startup.",
  });
  const text = `${args.intro}\n\n${args.title}\nStartup: ${args.startup}${args.note ? `\n${args.note}` : ""}\n\nOpen it here: ${url}`;
  return { subject: args.subject, html, text };
}

/** A problem report ("ticket") sent from inside the portal to the person who looks after it. */
export function ticketEmail(args: {
  title: string; details: string; steps: string; reporter: string; role: string; email: string;
  page: string; browser: string; screen: string; images: number;
}) {
  const subject = `[Offradius ticket] ${args.title}`;
  const when = new Date().toLocaleString("en-GB", { timeZone: "Africa/Cairo", dateStyle: "medium", timeStyle: "short" });
  const row = (label: string, value: string) =>
    `<tr><td style="padding:6px 0;width:96px;font-size:12px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;color:#6f6b64;vertical-align:top;">${esc(label)}</td><td style="padding:6px 0;font-size:14.5px;color:#1f1e1c;word-break:break-word;">${value}</td></tr>`;
  const block = (label: string, value: string) =>
    `<p style="margin:22px 0 6px;font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#6f6b64;">${esc(label)}</p>
     <div style="padding:14px 16px;background:#f4f2ee;border-radius:12px;font-size:15px;line-height:1.6;white-space:pre-wrap;word-break:break-word;">${esc(value)}</div>`;
  const pageLink = /^https?:\/\//i.test(args.page) ? `<a href="${esc(args.page)}" style="color:#2c2a27;">${esc(args.page)}</a>` : esc(args.page || "-");

  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:#ebe8e1;font-family:'Inter Tight','Helvetica Neue',Segoe UI,Helvetica,Arial,sans-serif;color:#1f1e1c;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ebe8e1;padding:32px 16px;">
  <tr><td align="center">
    <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:20px;overflow:hidden;">
      <tr><td style="background:#1f1e1c;padding:28px 36px;">
        <span style="font-size:24px;font-weight:500;letter-spacing:-0.03em;color:#f4f2ee;">offradius</span>
        <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#d6d0c6;margin-left:6px;"></span>
      </td></tr>
      <tr><td style="padding:34px 36px 30px;">
        <span style="display:inline-block;padding:4px 12px;border-radius:999px;background:#2c2a27;color:#ffffff;font-size:12px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;">Ticket</span>
        <h1 style="margin:14px 0 14px;font-size:24px;letter-spacing:-0.02em;">${esc(args.title)}</h1>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          ${row("From", `${esc(args.reporter)} (${esc(args.role)}) &middot; <a href="mailto:${esc(args.email)}" style="color:#2c2a27;">${esc(args.email)}</a>`)}
          ${row("Page", pageLink)}
          ${row("When", esc(when) + " (Cairo)")}
          ${row("Browser", esc(args.browser || "-"))}
          ${row("Screen", esc(args.screen || "-"))}
        </table>
        ${block("What they found", args.details)}
        ${block("How they found it (steps)", args.steps)}
        <p style="margin:22px 0 0;font-size:13.5px;color:#6f6b64;">${args.images ? `${args.images} screenshot${args.images === 1 ? "" : "s"} attached.` : "No screenshots attached."} Reply to this email to answer ${esc(args.reporter)} directly.</p>
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`;

  const text = [
    `Ticket: ${args.title}`, ``,
    `From: ${args.reporter} (${args.role}) <${args.email}>`, `Page: ${args.page || "-"}`, `When: ${when} (Cairo)`,
    `Browser: ${args.browser || "-"}`, `Screen: ${args.screen || "-"}`, ``,
    `WHAT THEY FOUND`, args.details, ``, `HOW THEY FOUND IT (STEPS)`, args.steps, ``,
    args.images ? `${args.images} screenshot(s) attached.` : `No screenshots attached.`,
  ].join("\n");
  return { subject, html, text };
}

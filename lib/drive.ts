// Read-only access to Google Drive through a service account ("the robot").
// The client shares a Drive folder with the robot's email as "Viewer"; the portal can then list it.
// Server-only: uses the private key from the environment. No extra packages: the sign-in is done by hand.
import { createSign } from "crypto";

const SCOPE = "https://www.googleapis.com/auth/drive.readonly";
const FOLDER = "application/vnd.google-apps.folder";
const SHORTCUT = "application/vnd.google-apps.shortcut";

export type DriveItem = {
  id: string;
  name: string;
  isFolder: boolean;
  size: number | null;
  modified: string | null;
  url: string; // opens the file or folder in Google Drive
  mime: string;
};

export const driveEmail = () => process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim() || null;
export const driveConfigured = () => !!driveEmail() && !!process.env.GOOGLE_PRIVATE_KEY?.trim();

const b64 = (v: string | Buffer) => Buffer.from(v).toString("base64url");

let cached: { token: string; expires: number } | null = null;

async function accessToken(): Promise<string> {
  if (cached && cached.expires > Date.now() + 60_000) return cached.token;
  const email = driveEmail();
  const key = process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, "\n").replace(/^"|"$/g, "");
  if (!email || !key) throw new DriveError("not_configured");

  const now = Math.floor(Date.now() / 1000);
  const header = b64(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64(JSON.stringify({ iss: email, scope: SCOPE, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }));
  const signature = createSign("RSA-SHA256").update(`${header}.${claim}`).sign(key).toString("base64url");

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${header}.${claim}.${signature}` }),
    cache: "no-store",
  });
  if (!res.ok) throw new DriveError("auth_failed");
  const json = (await res.json()) as { access_token: string; expires_in: number };
  cached = { token: json.access_token, expires: Date.now() + json.expires_in * 1000 };
  return cached.token;
}

export class DriveError extends Error {
  constructor(public code: "not_configured" | "auth_failed" | "not_found" | "failed") {
    super(code);
  }
}

async function api<T>(path: string, params: Record<string, string>): Promise<T> {
  const token = await accessToken();
  const url = `https://www.googleapis.com/drive/v3/${path}?${new URLSearchParams({ supportsAllDrives: "true", ...params })}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (res.status === 404 || res.status === 403) throw new DriveError("not_found");
  if (!res.ok) throw new DriveError("failed");
  return (await res.json()) as T;
}

/** Pulls the folder id out of a Drive link (or accepts a bare id). */
export function parseFolderId(input: string): string | null {
  const s = input.trim();
  const m = s.match(/\/folders\/([A-Za-z0-9_-]{10,})/) ?? s.match(/[?&]id=([A-Za-z0-9_-]{10,})/);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{15,}$/.test(s) ? s : null;
}

type RawFile = { id: string; name: string; mimeType: string; size?: string; modifiedTime?: string; webViewLink?: string; shortcutDetails?: { targetId?: string; targetMimeType?: string } };

/** Name of a folder, if the robot can see it and it really is a folder. */
export async function folderInfo(id: string): Promise<{ id: string; name: string } | null> {
  try {
    const f = await api<RawFile>(`files/${encodeURIComponent(id)}`, { fields: "id,name,mimeType" });
    return f.mimeType === FOLDER ? { id: f.id, name: f.name } : null;
  } catch (e) {
    if (e instanceof DriveError && e.code === "not_found") return null;
    throw e;
  }
}

/** Is `id` the root folder or somewhere inside it? (Stops anyone browsing folders that weren't linked.) */
export async function isInside(rootId: string, id: string): Promise<boolean> {
  let cur = id;
  for (let depth = 0; depth < 25; depth++) {
    if (cur === rootId) return true;
    let parents: string[] | undefined;
    try {
      parents = (await api<{ parents?: string[] }>(`files/${encodeURIComponent(cur)}`, { fields: "parents" })).parents;
    } catch {
      return false;
    }
    if (!parents?.length) return false;
    cur = parents[0];
  }
  return false;
}

/** The files and folders directly inside a Drive folder (folders first, then by name). */
export async function listFolder(id: string): Promise<DriveItem[]> {
  const out: DriveItem[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 5; page++) {
    const res = await api<{ files?: RawFile[]; nextPageToken?: string }>("files", {
      q: `'${id.replace(/'/g, "")}' in parents and trashed = false`,
      fields: "nextPageToken,files(id,name,mimeType,size,modifiedTime,webViewLink,shortcutDetails)",
      pageSize: "1000",
      includeItemsFromAllDrives: "true",
      orderBy: "folder,name",
      ...(pageToken ? { pageToken } : {}),
    });
    for (const f of res.files ?? []) {
      if (f.mimeType === SHORTCUT) continue; // shortcuts can point outside the linked folder
      const isFolder = f.mimeType === FOLDER;
      out.push({
        id: f.id,
        name: f.name,
        isFolder,
        size: f.size ? Number(f.size) : null,
        modified: f.modifiedTime ?? null,
        url: f.webViewLink ?? `https://drive.google.com/${isFolder ? "drive/folders" : "file/d"}/${f.id}${isFolder ? "" : "/view"}`,
        mime: f.mimeType,
      });
    }
    pageToken = res.nextPageToken;
    if (!pageToken) break;
  }
  return out;
}

// Shared by the Legal pages and their server actions (no server-only code in here).

export const LEGAL_BUCKET = "legal-files";
export const LEGAL_MAX_BYTES = 50 * 1024 * 1024; // matches the bucket limit in 007_legal_archive.sql

export type LgFolder = {
  id: string;
  parent_id: string | null;
  name: string;
  created_by_name: string | null;
  created_at: string;
};

export type LgFile = {
  id: string;
  folder_id: string | null;
  name: string;
  size_bytes: number;
  mime_type: string | null;
  uploader_name: string | null;
  uploader_role: "admin" | "employee" | "startup" | null;
  created_at: string;
};

export type LgRequest = {
  id: string;
  kind: "file" | "folder";
  target_id: string;
  target_name: string;
  requested_by: string | null;
  requested_by_name: string | null;
  created_at: string;
};

export type LgComment = {
  id: string;
  file_id: string;
  body: string;
  visible_to_startup: boolean;
  author_id: string | null;
  author_name: string | null;
  author_role: "admin" | "employee" | null;
  created_at: string;
};

/** A lock on a file or folder (admins see these; allowed_employees null = every employee, as usual). */
export type LgLock = {
  kind: "file" | "folder" | "drive";
  target_id: string;
  allowed_employees: string[] | null;
  hide_from_startup: boolean;
};

/** A linked Google Drive folder (the Drive id itself stays on the server). */
export type LgDriveLink = { id: string; folder_id: string | null; name: string; created_at: string };

/** An employee assigned to the startup, offered in the lock picker. */
export type LgEmployee = { id: string; name: string };

export const COMMENT_MAX = 2000;

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

// Shared by the Tasks & Requests page and its server actions (no server-only code in here).

export const REQ_BUCKET = "request-files";
export const REQ_MAX_BYTES = 25 * 1024 * 1024;
export const REQ_MAX_FILES = 10;
export const REQ_EXTENSIONS = ["pdf", "doc", "docx", "xls", "xlsx", "csv", "ppt", "pptx", "png", "jpg", "jpeg", "webp", "zip", "txt"];
export const REQ_ACCEPT = REQ_EXTENSIONS.map((e) => `.${e}`).join(",");
export const REQ_TITLE_MAX = 120;
export const REQ_DESC_MAX = 4000;
export const REQ_COMMENT_MAX = 2000;

export type ReqStatus = "new" | "accepted" | "in_progress" | "done" | "declined";
export type ReqPriority = "normal" | "urgent";

export const STATUSES: { key: ReqStatus; label: string; hint: string }[] = [
  { key: "new", label: "New", hint: "Waiting for Offradius to look at it" },
  { key: "accepted", label: "Accepted", hint: "Offradius will take care of it" },
  { key: "in_progress", label: "In progress", hint: "Being worked on" },
  { key: "done", label: "Done", hint: "Finished" },
  { key: "declined", label: "Declined", hint: "Offradius can't do this" },
];
export const STATUS_LABEL = Object.fromEntries(STATUSES.map((s) => [s.key, s.label])) as Record<ReqStatus, string>;

export type ReqRow = {
  id: string;
  title: string;
  original_title: string;
  description: string | null;
  priority: ReqPriority;
  status: ReqStatus;
  decline_reason: string | null;
  assigned_to: string | null;
  assigned_name: string | null;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
};

export type ReqFile = {
  id: string;
  request_id: string;
  file_name: string;
  size_bytes: number;
  uploader_name: string | null;
  created_at: string;
};

export type ReqComment = {
  id: string;
  request_id: string;
  body: string;
  author_id: string | null;
  author_name: string | null;
  author_role: "admin" | "employee" | "startup" | null;
  created_at: string;
};

export type ReqPerson = { id: string; name: string; role: "admin" | "employee" };

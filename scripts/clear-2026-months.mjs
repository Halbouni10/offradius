// One-off clean-up: removes the old MONTHLY 2026 Financial entries (Jan to Nov 2026) and every old "Financial report" file,
// because 2026 is now reported as one full-year entry. The full-year 2026 entry (stored under December 2026) is kept.
//
//   node scripts/clear-2026-months.mjs          shows what would be deleted (nothing is changed)
//   node scripts/clear-2026-months.mjs --yes    deletes it, including the files in storage
//
// Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from .env.local.
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "")]),
);
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const go = process.argv.includes("--yes");
const FROM = "2026-01-01", TO = "2026-11-01";

const docs = [];
for (let from = 0; ; from += 1000) {
  const { data, error } = await db.from("financial_documents").select("id, storage_path, month, doc_type").or(`and(month.gte.${FROM},month.lte.${TO}),doc_type.eq.financial_report`).range(from, from + 999);
  if (error) throw error;
  docs.push(...data);
  if (data.length < 1000) break;
}
const count = async (table) => {
  const { count, error } = await db.from(table).select("*", { count: "exact", head: true }).gte("month", FROM).lte("month", TO);
  if (error) throw error;
  return count ?? 0;
};
console.log(`Files to delete: ${docs.length}`);
for (const t of ["financial_figures", "financial_slots", "financial_deadlines"]) console.log(`${t}: ${await count(t)} rows`);
if (!go) { console.log("\nNothing was changed. Run again with --yes to delete."); process.exit(0); }

for (let i = 0; i < docs.length; i += 100) {
  const paths = docs.slice(i, i + 100).map((d) => d.storage_path);
  const { error } = await db.storage.from("financial-files").remove(paths);
  if (error) throw error;
}
if (docs.length) {
  for (let i = 0; i < docs.length; i += 200) {
    const { error } = await db.from("financial_documents").delete().in("id", docs.slice(i, i + 200).map((d) => d.id));
    if (error) throw error;
  }
}
for (const t of ["financial_figures", "financial_slots", "financial_deadlines"]) {
  const { error } = await db.from(t).delete().gte("month", FROM).lte("month", TO);
  if (error) throw error;
}
console.log("Done. The old 2026 monthly entries are gone.");

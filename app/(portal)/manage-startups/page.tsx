import { redirect } from "next/navigation";

// Merged into the Startup list tab. Kept so old bookmarks still work.
export default function Page() {
  redirect("/startups");
}

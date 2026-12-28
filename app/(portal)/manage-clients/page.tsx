import { redirect } from "next/navigation";

// Old address (renamed to Manage startups), kept so old bookmarks still work.
export default function Page() {
  redirect("/manage-startups");
}

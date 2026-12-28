import { redirect } from "next/navigation";

// Old address, kept so old bookmarks still work.
export default function Page() {
  redirect("/manage-employees");
}

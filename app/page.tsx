import { redirect } from "next/navigation";

// Middleware sends logged-out visitors to /login and logged-in users to /dashboard.
export default function Home() {
  redirect("/dashboard");
}

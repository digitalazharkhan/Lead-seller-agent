import { redirect } from "next/navigation";

export const metadata = {
  title: "AI Khan Lead Workspace",
  description: "Local workspace for managing leads, prospects, and task workflows.",
};

export default function OfficePage() {
  redirect("/");
}

import { redirect } from "next/navigation";

/** Its earlier address, which people may have saved. */
export default function RecommendationSettingsPage() {
  redirect("/skin-intelligence/recommendations");
}

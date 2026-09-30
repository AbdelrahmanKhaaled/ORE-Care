import { get } from "./client";
import type { DashboardStats } from "@/types/admin";

export async function getDashboardStats(): Promise<DashboardStats> {
  return get<DashboardStats>("/admin/dashboard");
}

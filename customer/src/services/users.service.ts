import { api, unwrap } from "@/services/api";
import type { CustomerProfile, ProfileUpdateInput } from "@/types/auth";

/** `GET /users/me` */
export async function getMyProfile(): Promise<CustomerProfile> {
  const response = await api.get("/users/me");
  return unwrap<CustomerProfile>(response.data);
}

/** `PATCH /users/me`: only the fields being changed are sent. */
export async function updateMyProfile(input: ProfileUpdateInput): Promise<CustomerProfile> {
  const response = await api.patch("/users/me", input);
  return unwrap<CustomerProfile>(response.data);
}

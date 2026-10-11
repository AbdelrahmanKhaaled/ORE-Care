import { api, unwrap } from "@/services/api";
import type { BeautyGoalOption, SkinOption, SkinProfile, SkinProfileInput, SkinProfileOptions, SkinProfileUpdate } from "@/types/skin-profile";

/** `GET /skin-profile/skin-types`, `/concerns` and `/goals`: the active choices, in the backend's order. */
export async function getSkinProfileOptions(): Promise<SkinProfileOptions> {
  const [skinTypes, concerns, goals] = await Promise.all([
    api.get("/skin-profile/skin-types").then((response) => unwrap<SkinOption[]>(response.data)),
    api.get("/skin-profile/concerns").then((response) => unwrap<SkinOption[]>(response.data)),
    api.get("/skin-profile/goals").then((response) => unwrap<BeautyGoalOption[]>(response.data)),
  ]);
  return { skinTypes, concerns, goals };
}

/** `GET /skin-profile` */
export async function getSkinProfile(): Promise<SkinProfile> {
  const response = await api.get("/skin-profile");
  return unwrap<SkinProfile>(response.data);
}

/** `POST /skin-profile`: the first save. */
export async function createSkinProfile(input: SkinProfileInput): Promise<SkinProfile> {
  const response = await api.post("/skin-profile", input);
  return unwrap<SkinProfile>(response.data);
}

/** `PATCH /skin-profile`: only the answers that changed. */
export async function updateSkinProfile(input: SkinProfileUpdate): Promise<SkinProfile> {
  const response = await api.patch("/skin-profile", input);
  return unwrap<SkinProfile>(response.data);
}

import type { PreviewProfile, RoutineConfig, RoutineCoverage, RoutinePreview, RoutineSettings, RoutineTemplate, RoutineTemplateState, RoutineTemplateVersion } from "@/types/skin-routine";
import { get, post, put } from "./client";

const BASE = "/admin/skin-routine";

export const getRoutineTemplate = () => get<RoutineTemplateState>(`${BASE}/template`);
export const getRoutineCoverage = () => get<RoutineCoverage>(`${BASE}/coverage`);
export const getRoutineTemplateVersions = async () => (await get<{ items: RoutineTemplateVersion[] }>(`${BASE}/template/versions`)).items;
export const getRoutineTemplateVersion = (version: number) => get<RoutineTemplateState["current"]>(`${BASE}/template/versions/${version}`);
/** Saves a new version, which applies to new routines at once. */
export const saveRoutineTemplate = (expectedVersion: number, config: RoutineTemplate, note: string | null) =>
  put<RoutineTemplateState>(`${BASE}/template`, { expectedVersion, config, note });
export const getRoutineSettings = () => get<RoutineSettings>(`${BASE}/settings`);
export const saveRoutineSettings = (expectedVersion: number, config: RoutineConfig) => put<RoutineSettings>(`${BASE}/settings`, { expectedVersion, config });
/** Stores nothing. `config` tries unsaved changes. */
export const previewRoutine = (profile: PreviewProfile, config?: RoutineTemplate) => post<RoutinePreview>(`${BASE}/preview`, { profile, ...(config && { config }) });

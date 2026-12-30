import type { QuestionnaireConfig, QuestionnaireDefinition, QuestionnaireState, QuestionnaireVersion } from "@/types/skin-questionnaire";
import { del, get, post, put } from "./client";

const BASE = "/admin/skin-questionnaire";

export const getQuestionnaireState = () => get<QuestionnaireState>(BASE);
/** The draft, or the published version when there is no draft. */
export const getQuestionnairePreview = () => get<QuestionnaireDefinition>(`${BASE}/preview`);
export const getQuestionnaireVersions = async () => (await get<{ items: QuestionnaireVersion[] }>(`${BASE}/versions`)).items;
export const getQuestionnaireVersion = (version: number) => get<QuestionnaireDefinition>(`${BASE}/versions/${version}`);
/** `expectedRevision` 0 creates the draft. */
export const saveQuestionnaireDraft = (expectedRevision: number, config: QuestionnaireConfig) =>
  put<QuestionnaireState>(`${BASE}/draft`, { expectedRevision, config });
export const discardQuestionnaireDraft = (expectedRevision: number) => del<QuestionnaireState>(`${BASE}/draft`, undefined, { expectedRevision });
export const publishQuestionnaire = (expectedRevision: number) => post<QuestionnaireState>(`${BASE}/publish`, { expectedRevision });

import { api, unwrap } from "@/services/api";
import type {
  CatalogProductRef,
  IngredientOption,
  OwnedProducts,
  OwnedProductUsage,
  Questionnaire,
  SkinPrivacy,
  SkinProfile,
  SubmitAnswers,
} from "@/types/skin-profile";

const BASE = "/skin-profile";
const get = async <T>(path: string, params?: object) => unwrap<T>((await api.get(`${BASE}${path}`, { params })).data);

export const getQuestionnaire = () => get<Questionnaire>("/questionnaire");
export const searchIngredients = async (search: string) => (await get<{ items: IngredientOption[] }>("/ingredients", { search })).items;
export const getSkinProfile = () => get<SkinProfile>("/details");
export const getOwnedProducts = () => get<OwnedProducts>("/owned-products");
export const getOwnedProductSuggestions = async () => (await get<{ items: CatalogProductRef[] }>("/owned-products/suggestions")).items;
export const getSkinPrivacy = () => get<SkinPrivacy>("/privacy");

export async function submitAnswers(input: SubmitAnswers): Promise<SkinProfile> {
  return unwrap<SkinProfile>((await api.put(`${BASE}/answers`, input)).data);
}

export async function saveOwnedProduct(productId: string, usage: OwnedProductUsage): Promise<OwnedProducts> {
  return unwrap<OwnedProducts>((await api.put(`${BASE}/owned-products/${encodeURIComponent(productId)}`, { usage })).data);
}

export async function removeOwnedProduct(productId: string): Promise<OwnedProducts> {
  return unwrap<OwnedProducts>((await api.delete(`${BASE}/owned-products/${encodeURIComponent(productId)}`)).data);
}

export async function setPersonalization(granted: boolean, noticeVersion: string): Promise<SkinPrivacy> {
  return unwrap<SkinPrivacy>((await api.put(`${BASE}/privacy`, { granted, noticeVersion })).data);
}

/** Deletes answers, history, assessments and owned products. */
export async function deleteSkinData(): Promise<void> {
  await api.delete(`${BASE}/data`);
}

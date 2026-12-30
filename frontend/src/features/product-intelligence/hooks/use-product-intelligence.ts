"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import * as api from "@/services/api/product-intelligence.api";
import { getProducts } from "@/services/api/products.api";
import { notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import { isStaleError } from "../utils/state";
import type { ChangeSource, ProductIntelligence, TaxonomyKind } from "@/types/product-intelligence";

const keys = adminKeys.productIntelligence;

export const useIntelligenceOptions = () =>
  useQuery({ queryKey: keys.options(), queryFn: api.getIntelligenceOptions, staleTime: 5 * 60_000 });

export const useProductIntelligence = (id: string) =>
  useQuery({ queryKey: keys.product(id), queryFn: () => api.getProductIntelligence(id) });

export const useIntelligenceHistory = (id: string, page: number, enabled: boolean) =>
  useQuery({
    queryKey: keys.history(id, page),
    queryFn: () => api.getIntelligenceHistory(id, page, 10),
    placeholderData: keepPreviousData,
    enabled,
  });

export const useIntelligenceSummaries = (ids: string[]) =>
  useQuery({
    queryKey: keys.summaries(ids),
    queryFn: () => api.getIntelligenceSummaries(ids),
    enabled: ids.length > 0,
    placeholderData: keepPreviousData,
  });

export const useIngredients = (query: api.IngredientQuery, enabled = true) =>
  useQuery({ queryKey: keys.library("ingredients", query), queryFn: () => api.getIngredients(query), enabled, placeholderData: keepPreviousData });
export const useIngredientGroups = (query: api.LibraryQuery) =>
  useQuery({ queryKey: keys.library("groups", query), queryFn: () => api.getIngredientGroups(query), placeholderData: keepPreviousData });
export const useRoutineSteps = () => useQuery({ queryKey: keys.library("steps", {}), queryFn: api.getRoutineSteps });
export const useCompatibilityRules = (query: api.RuleQuery) =>
  useQuery({ queryKey: keys.library("rules", query), queryFn: () => api.getCompatibilityRules(query), placeholderData: keepPreviousData });
export const useTemplates = (query: api.LibraryQuery) =>
  useQuery({ queryKey: keys.library("templates", query), queryFn: () => api.getTemplates(query), placeholderData: keepPreviousData });
export const useTaxonomy = (kind: TaxonomyKind) => useQuery({ queryKey: keys.library(kind, {}), queryFn: () => api.getTaxonomy(kind) });

export const useProductSearch = (search: string) =>
  useQuery({
    queryKey: keys.productSearch(search),
    queryFn: () => getProducts({ search, limit: 8 }),
    enabled: search.length > 0,
    placeholderData: keepPreviousData,
  });

/** Stores the saved product and refreshes everything derived from it. */
export function useAdoptProduct() {
  const client = useQueryClient();
  return (data: ProductIntelligence) => {
    client.setQueryData(keys.product(data.product.id), data);
    // Linked products, lists and the catalogue page show parts of the same data.
    void client.invalidateQueries({
      queryKey: keys.all,
      predicate: ({ queryKey }) => !(queryKey[2] === "product" && queryKey[3] === data.product.id) && queryKey[2] !== "options",
    });
    void client.invalidateQueries({ queryKey: adminKeys.products.all });
  };
}

/** Saves a library entry, then refreshes every product intelligence view because they all use the shared lists. */
export function useLibrarySave<TInput, TResult>(save: (input: TInput) => Promise<TResult>, message: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: save,
    onSuccess: () => {
      notifySuccess(message);
      return refreshAll(client);
    },
    // The open form keeps what was typed; opening the entry again then starts from the latest version.
    onError: (error) => (isStaleError(error) ? refreshAll(client) : undefined),
  });
}

export function useBulkChange(productIds: string[]) {
  const client = useQueryClient();
  const preview = useMutation({ mutationFn: (source: ChangeSource) => api.previewBulkChange(productIds, source) });
  const apply = useMutation({
    mutationFn: (input: { items: Array<{ productId: string; expectedVersion: number }>; source: ChangeSource; confirmOverwrite: boolean }) =>
      api.applyBulkChange(input.items, input.source, input.confirmOverwrite),
    // Some products can have been saved even when others failed, or when the answer never arrived.
    onSettled: () => refreshAll(client),
  });
  return { preview, apply };
}

function refreshAll(client: ReturnType<typeof useQueryClient>) {
  const all: QueryKey[] = [keys.all, adminKeys.products.all];
  return Promise.all(all.map((queryKey) => client.invalidateQueries({ queryKey })));
}

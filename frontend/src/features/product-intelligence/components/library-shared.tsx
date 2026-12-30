"use client";

import * as React from "react";
import { PencilIcon, PlusIcon } from "lucide-react";
import { Can, useCan } from "@/components/shared/can";
import { FormField, describedBy, fieldClass } from "@/components/shared/form-fields";
import { BrandButton } from "@/design-system/components/buttons";
import { FilterSelect, SearchInput } from "@/design-system/components/inputs";
import { ModalDialog } from "@/design-system/components/modals";
import { DataTableContainer, TableEmptyState, TableSkeletonRows, TableStateRow, tableHeadClass } from "@/design-system/components/tables";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import type { Copy } from "../copy";
import { useIntelligenceLanguage } from "../language";
import { errorText, serverFieldErrors } from "../utils/state";
import { FormAlert, LoadError, NumberInput, Pager } from "./shared";

export const PAGE_SIZE = 20;

/** Search, active filter and page of a paged list. Any change of filter starts again at page 1. */
export function useListState() {
  const [search, setSearchValue] = React.useState("");
  const [active, setActiveValue] = React.useState("");
  const [page, setPage] = React.useState(1);
  const term = useDebouncedValue(search.trim(), 250);
  return {
    search,
    active,
    page,
    setPage,
    setSearch: (value: string) => {
      setSearchValue(value);
      setPage(1);
    },
    setActive: (value: string) => {
      setActiveValue(value);
      setPage(1);
    },
    query: { page, limit: PAGE_SIZE, search: term || undefined, isActive: active === "" ? undefined : active === "true" },
  };
}

export function ListToolbar({ list, children, addLabel, onAdd }: { list?: ReturnType<typeof useListState>; children?: React.ReactNode; addLabel: string; onAdd: () => void }) {
  const { t } = useIntelligenceLanguage();
  return (
    <div className="flex flex-wrap items-center gap-3">
      {list ? (
        <>
          <SearchInput value={list.search} onChange={list.setSearch} placeholder={t.common.search} maxLength={100} wrapperClassName="w-full sm:w-64" />
          <FilterSelect label={t.common.showInactive} value={list.active} onChange={(event) => list.setActive(event.target.value)}>
            <option value="">{t.common.all}</option>
            <option value="true">{t.common.active}</option>
            <option value="false">{t.common.inactive}</option>
          </FilterSelect>
        </>
      ) : null}
      {children}
      <Can permission="products.update">
        <BrandButton size="sm" className="ms-auto" onClick={onAdd} leftIcon={<PlusIcon className="size-3.5" aria-hidden="true" />}>
          {addLabel}
        </BrandButton>
      </Can>
    </div>
  );
}

export interface Column<T> {
  header: string;
  cell: (item: T) => React.ReactNode;
}

/** Table with its loading, error, empty and read-only states. */
export function LibraryTable<T extends { id: string }>({
  label,
  columns,
  query,
  items,
  rowName,
  onEdit,
  extraActions,
  page,
  onPage,
  totalPages = 1,
}: {
  label: string;
  columns: Column<T>[];
  query: { isPending: boolean; error: unknown; refetch: () => unknown; isPlaceholderData?: boolean };
  items: T[] | undefined;
  rowName: (item: T) => string;
  onEdit?: (item: T) => void;
  extraActions?: (item: T) => React.ReactNode;
  page?: number;
  onPage?: (page: number) => void;
  totalPages?: number;
}) {
  const { t } = useIntelligenceLanguage();
  const canEdit = useCan("products.update");
  const hasActions = Boolean(extraActions) || (canEdit && Boolean(onEdit));
  const span = columns.length + (hasActions ? 1 : 0);
  if (query.error && !items) return <LoadError error={query.error} onRetry={() => query.refetch()} />;
  return (
    <div className="flex flex-col gap-3">
      <DataTableContainer label={label} isRefreshing={query.isPlaceholderData}>
        <table aria-label={label} className="w-full min-w-[720px] text-start text-xs">
          <thead className={tableHeadClass}>
            <tr>
              {columns.map((column) => (
                <th key={column.header} scope="col" className="p-3 text-start">{column.header}</th>
              ))}
              {hasActions ? <th scope="col" className="p-3 text-end">{t.common.actions}</th> : null}
            </tr>
          </thead>
          {query.isPending ? (
            <TableSkeletonRows cols={span} rows={5} />
          ) : !items || items.length === 0 ? (
            <TableStateRow colSpan={span}>
              <TableEmptyState title={t.library.empty} description={t.library.emptyHint} />
            </TableStateRow>
          ) : (
            <tbody className="divide-y divide-border/60">
              {items.map((item) => (
                <tr key={item.id} className="align-top">
                  {columns.map((column) => (
                    <td key={column.header} className="p-3 text-foreground">{column.cell(item)}</td>
                  ))}
                  {hasActions ? (
                    <td className="whitespace-nowrap p-3 text-end">
                      <span className="inline-flex gap-2">
                        {extraActions?.(item)}
                        {canEdit && onEdit ? (
                          <BrandButton
                            variant="outline"
                            size="xs"
                            aria-label={t.common.editItem(rowName(item))}
                            onClick={() => onEdit(item)}
                            leftIcon={<PencilIcon className="size-3" aria-hidden="true" />}
                          >
                            {t.common.edit}
                          </BrandButton>
                        ) : null}
                      </span>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          )}
        </table>
      </DataTableContainer>
      {page && onPage ? <Pager page={page} totalPages={totalPages} onChange={onPage} /> : null}
    </div>
  );
}

/** Name cell: the current language first, the other one below it, so a missing translation is visible. */
export function NameCell({ item }: { item: { nameEn: string; nameAr: string | null } }) {
  const { locale } = useIntelligenceLanguage();
  const [first, second] = locale === "ar" ? [item.nameAr, item.nameEn] : [item.nameEn, item.nameAr];
  return (
    <span className="flex flex-col">
      <span dir="auto" className="font-semibold">{first ?? "—"}</span>
      <span dir="auto" className="text-[11px] text-muted-foreground">{second ?? "—"}</span>
    </span>
  );
}

// -----------------------------------------------------------------------------
// Forms
// -----------------------------------------------------------------------------

export type Errors<T> = Partial<Record<Extract<keyof T, string>, string>>;
interface SaveMutation<T> {
  mutate: (input: T, options: { onSuccess: () => void; onError: (error: unknown) => void }) => void;
  isPending: boolean;
  error: unknown;
}

/** State of one create/edit dialog: values, messages found before saving and messages sent back by the API. */
export function useEntryForm<T extends object>(initial: T, validate: (values: T, t: Copy) => Errors<T>, save: SaveMutation<T>, onClose: () => void) {
  const { t, locale } = useIntelligenceLanguage();
  const [values, setValues] = React.useState(initial);
  const [errors, setErrors] = React.useState<Errors<T>>({});
  return {
    values,
    errors,
    set: (change: Partial<T>) => {
      setValues((current) => ({ ...current, ...change }));
      setErrors((current) => ({ ...current, ...Object.fromEntries(Object.keys(change).map((key) => [key, undefined])) }));
    },
    submit: () => {
      const found = Object.fromEntries(Object.entries(validate(values, t)).filter(([, message]) => message)) as Errors<T>;
      setErrors(found);
      if (Object.keys(found).length > 0) return;
      save.mutate(values, { onSuccess: onClose, onError: (error) => setErrors(serverFieldErrors(error, locale) as Errors<T>) });
    },
    isPending: save.isPending,
    failure: save.error ? errorText(save.error, t, locale) : null,
  };
}

export function EntryDialog({
  title,
  description,
  form,
  onClose,
  wide,
  locked,
  children,
}: {
  title: string;
  description?: string;
  form: { submit: () => void; isPending: boolean; failure: string | null };
  onClose: () => void;
  wide?: boolean;
  /** Shown for reading only: there is nothing to save. */
  locked?: boolean;
  children: React.ReactNode;
}) {
  const { t } = useIntelligenceLanguage();
  return (
    <ModalDialog
      isOpen
      onClose={form.isPending ? () => undefined : onClose}
      title={title}
      description={description}
      maxWidth={wide ? "4xl" : "xl"}
      closeLabel={t.common.close}
      footer={
        <>
          <BrandButton variant="outline" size="sm" disabled={form.isPending} onClick={onClose}>{locked ? t.common.close : t.common.cancel}</BrandButton>
          {locked ? null : <BrandButton size="sm" isLoading={form.isPending} onClick={form.submit}>{t.common.save}</BrandButton>}
        </>
      }
    >
      <fieldset disabled={form.isPending} className="flex min-w-0 flex-col gap-4">
        {children}
        {form.failure ? <FormAlert>{form.failure}</FormAlert> : null}
      </fieldset>
    </ModalDialog>
  );
}

export function TextField({
  label,
  value,
  onChange,
  error,
  hint,
  required,
  multiline,
  dir = "auto",
  maxLength,
  disabled,
}: {
  label: string;
  value: string | null;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
  required?: boolean;
  multiline?: boolean;
  dir?: "ltr" | "rtl" | "auto";
  maxLength?: number;
  disabled?: boolean;
}) {
  const id = React.useId();
  const props = {
    ...describedBy(id, error, hint),
    dir,
    disabled,
    maxLength,
    value: value ?? "",
    className: fieldClass,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(event.target.value),
  };
  return (
    <FormField id={id} label={label} error={error} hint={hint} required={required}>
      {multiline ? <textarea {...props} rows={3} /> : <input {...props} />}
    </FormField>
  );
}

export function SelectField({ label, value, onChange, error, required, disabled, children }: { label: string; value: string; onChange: (value: string) => void; error?: string; required?: boolean; disabled?: boolean; children: React.ReactNode }) {
  const id = React.useId();
  return (
    <FormField id={id} label={label} error={error} required={required}>
      <select {...describedBy(id, error)} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} className={fieldClass}>
        {children}
      </select>
    </FormField>
  );
}

export function OrderField({ value, onChange, error }: { value: number | null; onChange: (value: number | null) => void; error?: string }) {
  const { t } = useIntelligenceLanguage();
  const id = React.useId();
  return (
    <FormField id={id} label={t.common.order} error={error}>
      <NumberInput {...describedBy(id, error)} min={0} max={1000} value={value} onChange={onChange} />
    </FormField>
  );
}

export const required = (value: string | null | undefined, t: Copy) => (value?.trim() ? undefined : t.validation.required);
export const validCode = (value: string | undefined, t: Copy) =>
  /^[A-Z][A-Z0-9_]{1,49}$/.test((value ?? "").trim().toUpperCase()) ? undefined : t.validation.code;
export const validOrder = (value: number | null, t: Copy) =>
  value !== null && Number.isInteger(value) && value >= 0 && value <= 1000 ? undefined : t.validation.number(0, 1000);
/** The API stores "not set" as null, never as an empty string. */
export const orNull = (value: string | null | undefined) => value?.trim() || null;

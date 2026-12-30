"use client";

import * as React from "react";
import { ChipMultiSelect, ToggleSwitch } from "@/components/shared/form-fields";
import { StatusBadge } from "@/design-system/components/badges";
import { FilterSelect } from "@/design-system/components/inputs";
import { saveIngredient, saveIngredientGroup, saveRoutineStep, saveTaxonomyOption } from "@/services/api/product-intelligence.api";
import type { Ingredient, IngredientGroup, Named, RoutineStep, TaxonomyKind, TaxonomyOption } from "@/types/product-intelligence";
import { useIngredientGroups, useIngredients, useIntelligenceOptions, useLibrarySave, useRoutineSteps, useTaxonomy } from "../hooks/use-product-intelligence";
import { useIntelligenceLanguage } from "../language";
import {
  EntryDialog,
  LibraryTable,
  ListToolbar,
  NameCell,
  OrderField,
  TextField,
  orNull,
  required,
  useEntryForm,
  useListState,
  validCode,
  validOrder,
} from "./library-shared";
import { ActiveBadge, CheckboxField, FormAlert, IngredientPicker, RemoveButton } from "./shared";

/** `null` = closed, `"new"` = creating, an item = editing it. */
type Editing<T> = T | "new" | null;
const existing = <T,>(editing: Editing<T>): T | null => (editing === "new" ? null : editing);

function ActiveSwitch({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  const { t } = useIntelligenceLanguage();
  const id = React.useId();
  return <ToggleSwitch id={id} checked={checked} onChange={onChange} label={t.common.active} description={t.library.deactivateHint} />;
}

function NamePair({ form, arabicRequired }: { form: { values: { nameEn: string; nameAr: string }; errors: { nameEn?: string; nameAr?: string }; set: (change: { nameEn?: string; nameAr?: string }) => void }; arabicRequired?: boolean }) {
  const { t } = useIntelligenceLanguage();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <TextField label={t.common.nameEn} required dir="ltr" value={form.values.nameEn} error={form.errors.nameEn} onChange={(nameEn) => form.set({ nameEn })} />
      <TextField label={t.common.nameAr} required={arabicRequired} dir="rtl" value={form.values.nameAr} error={form.errors.nameAr} onChange={(nameAr) => form.set({ nameAr })} />
    </div>
  );
}

// -----------------------------------------------------------------------------
// Skin types, concerns and goals
// -----------------------------------------------------------------------------

export function TaxonomyPanel({ kind }: { kind: TaxonomyKind }) {
  const { t } = useIntelligenceLanguage();
  const query = useTaxonomy(kind);
  const [editing, setEditing] = React.useState<Editing<TaxonomyOption>>(null);
  const { nameOf } = useIntelligenceLanguage();
  return (
    <div className="flex flex-col gap-4">
      <ListToolbar addLabel={t.library.add[kind]} onAdd={() => setEditing("new")} />
      <LibraryTable
        label={t.library.tabs[kind]}
        query={query}
        items={query.data}
        rowName={nameOf}
        onEdit={setEditing}
        columns={[
          { header: `${t.common.nameEn} / ${t.common.nameAr}`, cell: (item) => <NameCell item={item} /> },
          { header: t.common.code, cell: (item) => <span className="font-mono text-[11px]">{item.code}</span> },
          { header: t.common.order, cell: (item) => item.sortOrder },
          { header: t.common.products, cell: (item) => item.productCount },
          ...(kind === "skin-concerns"
            ? [
                {
                  header: t.library.merged,
                  cell: (item: TaxonomyOption) => (
                    <span title={t.library.mergedHint}>{item.mergedOptions.map((option) => option.name).join(", ") || "—"}</span>
                  ),
                },
              ]
            : []),
          { header: t.common.status, cell: (item) => <ActiveBadge isActive={item.isActive} /> },
        ]}
      />
      {editing ? <TaxonomyDialog kind={kind} item={existing(editing)} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function TaxonomyDialog({ kind, item, onClose }: { kind: TaxonomyKind; item: TaxonomyOption | null; onClose: () => void }) {
  const { t, nameOf } = useIntelligenceLanguage();
  interface Values { code: string; nameEn: string; nameAr: string; descriptionEn: string; descriptionAr: string; sortOrder: number | null; isActive: boolean }
  const hasDescription = kind !== "beauty-goals";
  const save = useLibrarySave(
    (values: Values) =>
      saveTaxonomyOption(kind, item, {
        ...(item ? {} : { code: values.code.trim().toUpperCase() }),
        nameEn: values.nameEn.trim(),
        nameAr: orNull(values.nameAr),
        ...(hasDescription && { descriptionEn: orNull(values.descriptionEn), descriptionAr: orNull(values.descriptionAr) }),
        sortOrder: values.sortOrder ?? 0,
        isActive: values.isActive,
      }),
    t.common.saved
  );
  const form = useEntryForm<Values>(
    {
      code: item?.code ?? "",
      nameEn: item?.nameEn ?? "",
      nameAr: item?.nameAr ?? "",
      descriptionEn: item?.descriptionEn ?? "",
      descriptionAr: item?.descriptionAr ?? "",
      sortOrder: item?.sortOrder ?? 0,
      isActive: item?.isActive ?? true,
    },
    (values, copy) => ({
      code: item ? undefined : validCode(values.code, copy),
      nameEn: required(values.nameEn, copy),
      sortOrder: validOrder(values.sortOrder, copy),
    }),
    save,
    onClose
  );
  return (
    <EntryDialog title={item ? t.common.editItem(nameOf(item)) : t.library.add[kind]} form={form} onClose={onClose}>
      <TextField label={t.common.code} required={!item} disabled={Boolean(item)} dir="ltr" value={form.values.code} hint={t.common.codeHint} error={form.errors.code} onChange={(code) => form.set({ code })} />
      <NamePair form={form} />
      {hasDescription ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={t.library.descriptionEn} dir="ltr" multiline maxLength={255} value={form.values.descriptionEn} onChange={(descriptionEn) => form.set({ descriptionEn })} />
          <TextField label={t.library.descriptionAr} dir="rtl" multiline maxLength={255} value={form.values.descriptionAr} onChange={(descriptionAr) => form.set({ descriptionAr })} />
        </div>
      ) : null}
      <OrderField value={form.values.sortOrder} error={form.errors.sortOrder} onChange={(sortOrder) => form.set({ sortOrder })} />
      <ActiveSwitch checked={form.values.isActive} onChange={(isActive) => form.set({ isActive })} />
    </EntryDialog>
  );
}

// -----------------------------------------------------------------------------
// Ingredients
// -----------------------------------------------------------------------------

export function IngredientsPanel() {
  const { t, nameOf, locale } = useIntelligenceLanguage();
  const list = useListState();
  const options = useIntelligenceOptions();
  const [groupId, setGroupId] = React.useState("");
  const [allergensOnly, setAllergensOnly] = React.useState(false);
  const query = useIngredients({ ...list.query, groupId: groupId || undefined, isAllergen: allergensOnly || undefined });
  const [editing, setEditing] = React.useState<Editing<Ingredient>>(null);
  return (
    <div className="flex flex-col gap-4">
      <ListToolbar list={list} addLabel={t.library.add.ingredients} onAdd={() => setEditing("new")}>
        <FilterSelect
          label={t.library.group}
          value={groupId}
          onChange={(event) => {
            setGroupId(event.target.value);
            list.setPage(1);
          }}
        >
          <option value="">{t.common.all}</option>
          {options.data?.ingredientGroups.map((group) => (
            <option key={group.id} value={group.id}>{nameOf(group)}</option>
          ))}
        </FilterSelect>
        <CheckboxField
          label={t.library.allergenOnly}
          checked={allergensOnly}
          onChange={(checked) => {
            setAllergensOnly(checked);
            list.setPage(1);
          }}
        />
      </ListToolbar>
      <LibraryTable
        label={t.library.tabs.ingredients}
        query={query}
        items={query.data?.items}
        rowName={nameOf}
        onEdit={setEditing}
        page={list.page}
        onPage={list.setPage}
        totalPages={query.data?.pagination.totalPages}
        columns={[
          {
            header: `${t.common.nameEn} / ${t.common.nameAr}`,
            cell: (item) => (
              <>
                <NameCell item={item} />
                {item.isAllergen ? <StatusBadge variant="pending" className="mt-1">{t.ingredients.isAllergen}</StatusBadge> : null}
              </>
            ),
          },
          { header: t.library.aliases, cell: (item) => item.aliases.join(locale === "ar" ? "، " : ", ") || "—" },
          { header: t.library.groups, cell: (item) => item.groups.map(nameOf).join(locale === "ar" ? "، " : ", ") || "—" },
          { header: t.common.products, cell: (item) => item.productCount },
          { header: t.common.status, cell: (item) => <ActiveBadge isActive={item.isActive} /> },
        ]}
      />
      {editing ? <IngredientDialog item={existing(editing)} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function IngredientDialog({ item, onClose }: { item: Ingredient | null; onClose: () => void }) {
  const { t, nameOf } = useIntelligenceLanguage();
  const options = useIntelligenceOptions();
  const allergenId = React.useId();
  interface Values { nameEn: string; nameAr: string; aliases: string; groupIds: string[]; isAllergen: boolean; warningEn: string; warningAr: string; sourceReference: string; isActive: boolean }
  const save = useLibrarySave(
    (values: Values) =>
      saveIngredient(item, {
        nameEn: values.nameEn.trim(),
        nameAr: orNull(values.nameAr),
        aliases: values.aliases.split(/[,،]/).map((alias) => alias.trim()).filter(Boolean),
        groupIds: values.groupIds,
        isAllergen: values.isAllergen,
        warningEn: orNull(values.warningEn),
        warningAr: orNull(values.warningAr),
        sourceReference: orNull(values.sourceReference),
        isActive: values.isActive,
      }),
    t.common.saved
  );
  const form = useEntryForm<Values>(
    {
      nameEn: item?.nameEn ?? "",
      nameAr: item?.nameAr ?? "",
      aliases: item?.aliases.join(", ") ?? "",
      groupIds: item?.groups.map((group) => group.id) ?? [],
      isAllergen: item?.isAllergen ?? false,
      warningEn: item?.warningEn ?? "",
      warningAr: item?.warningAr ?? "",
      sourceReference: item?.sourceReference ?? "",
      isActive: item?.isActive ?? true,
    },
    (values, copy) => ({ nameEn: required(values.nameEn, copy) }),
    save,
    onClose
  );
  // An inactive group the ingredient already belongs to must stay visible, or saving would look like it kept a hidden value.
  const groups = [...(options.data?.ingredientGroups ?? [])];
  for (const group of item?.groups ?? []) if (!groups.some((known) => known.id === group.id)) groups.push(group);
  return (
    <EntryDialog title={item ? t.common.editItem(nameOf(item)) : t.library.add.ingredients} form={form} onClose={onClose}>
      <NamePair form={form} />
      <TextField label={t.library.aliases} hint={t.library.aliasesHint} value={form.values.aliases} error={form.errors.aliases} onChange={(aliases) => form.set({ aliases })} />
      <ChipMultiSelect
        label={t.library.groups}
        options={groups.map((group) => ({ id: group.id, name: nameOf(group) }))}
        value={form.values.groupIds}
        onChange={(groupIds) => form.set({ groupIds })}
        isLoading={options.isPending}
        emptyText={t.common.noOptions}
        countText={(count) => `${count} ${t.common.selected}`}
      />
      <ToggleSwitch id={allergenId} checked={form.values.isAllergen} onChange={(isAllergen) => form.set({ isAllergen })} label={t.library.allergen} description={t.library.allergenHint} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t.library.warningEn} dir="ltr" multiline maxLength={1000} value={form.values.warningEn} onChange={(warningEn) => form.set({ warningEn })} />
        <TextField label={t.library.warningAr} dir="rtl" multiline maxLength={1000} value={form.values.warningAr} onChange={(warningAr) => form.set({ warningAr })} />
      </div>
      <TextField label={t.library.source} hint={t.library.sourceHint} maxLength={500} value={form.values.sourceReference} onChange={(sourceReference) => form.set({ sourceReference })} />
      <ActiveSwitch checked={form.values.isActive} onChange={(isActive) => form.set({ isActive })} />
    </EntryDialog>
  );
}

// -----------------------------------------------------------------------------
// Ingredient groups
// -----------------------------------------------------------------------------

export function GroupsPanel() {
  const { t, nameOf } = useIntelligenceLanguage();
  const list = useListState();
  const query = useIngredientGroups(list.query);
  const [editing, setEditing] = React.useState<Editing<IngredientGroup>>(null);
  return (
    <div className="flex flex-col gap-4">
      <ListToolbar list={list} addLabel={t.library.add.groups} onAdd={() => setEditing("new")} />
      <LibraryTable
        label={t.library.tabs.groups}
        query={query}
        items={query.data?.items}
        rowName={nameOf}
        onEdit={setEditing}
        page={list.page}
        onPage={list.setPage}
        totalPages={query.data?.pagination.totalPages}
        columns={[
          { header: `${t.common.nameEn} / ${t.common.nameAr}`, cell: (item) => <NameCell item={item} /> },
          { header: t.common.code, cell: (item) => <span className="font-mono text-[11px]">{item.code}</span> },
          { header: t.library.members, cell: (item) => item.ingredients.length },
          { header: t.common.status, cell: (item) => <ActiveBadge isActive={item.isActive} /> },
        ]}
      />
      {editing ? <GroupDialog item={existing(editing)} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function GroupDialog({ item, onClose }: { item: IngredientGroup | null; onClose: () => void }) {
  const { t, nameOf } = useIntelligenceLanguage();
  interface Values { code: string; nameEn: string; nameAr: string; isActive: boolean; ingredientIds: Named[] }
  const save = useLibrarySave(
    (values: Values) =>
      saveIngredientGroup(item, {
        ...(item ? {} : { code: values.code.trim().toUpperCase() }),
        nameEn: values.nameEn.trim(),
        nameAr: values.nameAr.trim(),
        isActive: values.isActive,
        ingredientIds: values.ingredientIds.map((ingredient) => ingredient.id),
      }),
    t.common.saved
  );
  const form = useEntryForm<Values>(
    { code: item?.code ?? "", nameEn: item?.nameEn ?? "", nameAr: item?.nameAr ?? "", isActive: item?.isActive ?? true, ingredientIds: item?.ingredients ?? [] },
    (values, copy) => ({
      code: item ? undefined : validCode(values.code, copy),
      nameEn: required(values.nameEn, copy),
      nameAr: required(values.nameAr, copy),
    }),
    save,
    onClose
  );
  const members = form.values.ingredientIds;
  return (
    <EntryDialog title={item ? t.common.editItem(nameOf(item)) : t.library.add.groups} form={form} onClose={onClose}>
      <TextField label={t.common.code} required={!item} disabled={Boolean(item)} dir="ltr" value={form.values.code} hint={t.common.codeHint} error={form.errors.code} onChange={(code) => form.set({ code })} />
      <NamePair form={form} arabicRequired />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-xs font-semibold text-foreground">{t.library.members}</legend>
        {members.length > 0 ? (
          <ul aria-label={t.library.members} className="flex flex-wrap gap-1.5">
            {members.map((member) => (
              <li key={member.id} className="inline-flex items-center gap-1 rounded-full bg-primary/10 ps-3 text-[11px] font-medium text-primary">
                {nameOf(member)}
                <RemoveButton name={nameOf(member)} onClick={() => form.set({ ingredientIds: members.filter((other) => other.id !== member.id) })} />
              </li>
            ))}
          </ul>
        ) : null}
        <IngredientPicker excluded={members.map((member) => member.id)} onPick={(ingredient) => form.set({ ingredientIds: [...members, ingredient] })} />
        {form.errors.ingredientIds ? <FormAlert>{form.errors.ingredientIds}</FormAlert> : null}
      </fieldset>
      <ActiveSwitch checked={form.values.isActive} onChange={(isActive) => form.set({ isActive })} />
    </EntryDialog>
  );
}

// -----------------------------------------------------------------------------
// Routine steps
// -----------------------------------------------------------------------------

export function StepsPanel() {
  const { t, nameOf } = useIntelligenceLanguage();
  const query = useRoutineSteps();
  const [editing, setEditing] = React.useState<Editing<RoutineStep>>(null);
  const yesNo = (value: boolean) => (value ? t.common.yes : t.common.no);
  return (
    <div className="flex flex-col gap-4">
      <ListToolbar addLabel={t.library.add.steps} onAdd={() => setEditing("new")} />
      <LibraryTable
        label={t.library.tabs.steps}
        query={query}
        items={query.data}
        rowName={nameOf}
        onEdit={setEditing}
        columns={[
          { header: t.common.order, cell: (item) => item.sortOrder },
          {
            header: `${t.common.nameEn} / ${t.common.nameAr}`,
            cell: (item) => (
              <>
                <NameCell item={item} />
                {item.isCore ? <StatusBadge variant="admin" className="mt-1">{t.library.core}</StatusBadge> : null}
              </>
            ),
          },
          { header: t.common.code, cell: (item) => <span className="font-mono text-[11px]">{item.code}</span> },
          { header: t.library.morning, cell: (item) => yesNo(item.defaultMorning) },
          { header: t.library.evening, cell: (item) => yesNo(item.defaultEvening) },
          { header: t.common.status, cell: (item) => <ActiveBadge isActive={item.isActive} /> },
        ]}
      />
      {editing ? <StepDialog item={existing(editing)} nextOrder={Math.max(0, ...(query.data ?? []).map((step) => step.sortOrder)) + 10} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function StepDialog({ item, nextOrder, onClose }: { item: RoutineStep | null; nextOrder: number; onClose: () => void }) {
  const { t, nameOf } = useIntelligenceLanguage();
  interface Values { code: string; nameEn: string; nameAr: string; sortOrder: number | null; defaultMorning: boolean; defaultEvening: boolean; isActive: boolean }
  const save = useLibrarySave(
    (values: Values) =>
      saveRoutineStep(item, {
        ...(item ? {} : { code: values.code.trim().toUpperCase() }),
        nameEn: values.nameEn.trim(),
        nameAr: values.nameAr.trim(),
        sortOrder: values.sortOrder ?? 0,
        defaultMorning: values.defaultMorning,
        defaultEvening: values.defaultEvening,
        isActive: values.isActive,
      }),
    t.common.saved
  );
  const form = useEntryForm<Values>(
    {
      code: item?.code ?? "",
      nameEn: item?.nameEn ?? "",
      nameAr: item?.nameAr ?? "",
      sortOrder: item?.sortOrder ?? Math.min(nextOrder, 1000),
      defaultMorning: item?.defaultMorning ?? true,
      defaultEvening: item?.defaultEvening ?? true,
      isActive: item?.isActive ?? true,
    },
    (values, copy) => ({
      code: item ? undefined : validCode(values.code, copy),
      nameEn: required(values.nameEn, copy),
      nameAr: required(values.nameAr, copy),
      sortOrder: validOrder(values.sortOrder, copy),
      defaultMorning: values.defaultMorning || values.defaultEvening ? undefined : copy.validation.period,
    }),
    save,
    onClose
  );
  return (
    <EntryDialog title={item ? t.common.editItem(nameOf(item)) : t.library.add.steps} form={form} onClose={onClose}>
      <TextField label={t.common.code} required={!item} disabled={Boolean(item)} dir="ltr" value={form.values.code} hint={t.common.codeHint} error={form.errors.code} onChange={(code) => form.set({ code })} />
      <NamePair form={form} arabicRequired />
      <OrderField value={form.values.sortOrder} error={form.errors.sortOrder} onChange={(sortOrder) => form.set({ sortOrder })} />
      <div className="flex flex-wrap gap-6">
        <CheckboxField label={t.library.morning} checked={form.values.defaultMorning} onChange={(defaultMorning) => form.set({ defaultMorning })} />
        <CheckboxField label={t.library.evening} checked={form.values.defaultEvening} onChange={(defaultEvening) => form.set({ defaultEvening, defaultMorning: form.values.defaultMorning })} />
      </div>
      {form.errors.defaultMorning ? <FormAlert>{form.errors.defaultMorning}</FormAlert> : null}
      <ActiveSwitch checked={form.values.isActive} onChange={(isActive) => form.set({ isActive })} />
    </EntryDialog>
  );
}

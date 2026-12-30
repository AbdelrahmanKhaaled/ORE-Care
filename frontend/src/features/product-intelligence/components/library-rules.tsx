"use client";

import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import { useCan } from "@/components/shared/can";
import { ToggleSwitch } from "@/components/shared/form-fields";
import { BrandButton } from "@/design-system/components/buttons";
import { StatusBadge } from "@/design-system/components/badges";
import { FilterSelect } from "@/design-system/components/inputs";
import { ModalDialog } from "@/design-system/components/modals";
import { notifySuccess } from "@/lib/notify";
import { adminKeys } from "@/lib/query-keys";
import {
  createCompatibilityRule,
  createTemplate,
  setCompatibilityRuleStatus,
  updateCompatibilityRule,
  updateTemplate,
} from "@/services/api/product-intelligence.api";
import type {
  CompatibilityRule,
  IntelligenceField,
  IntelligenceTemplate,
  Named,
  RuleEffect,
  RuleScope,
  RuleStatus,
} from "@/types/product-intelligence";
import { useCompatibilityRules, useIntelligenceOptions, useLibrarySave, useTemplates } from "../hooks/use-product-intelligence";
import { useIntelligenceLanguage } from "../language";
import { TEMPLATE_FIELDS, errorText } from "../utils/state";
import { FieldControl, hasValue, initialValue } from "./field-control";
import {
  EntryDialog,
  LibraryTable,
  ListToolbar,
  SelectField,
  TextField,
  orNull,
  required,
  useEntryForm,
  useListState,
} from "./library-shared";
import { ActiveBadge, FormAlert, IngredientPicker, OutcomeBadge, RemoveButton } from "./shared";

const SCOPES: RuleScope[] = ["SAME_ROUTINE", "SAME_PERIOD", "SKIN_TYPE"];
const EFFECTS: RuleEffect[] = ["BLOCK", "WARN", "ALLOW"];

// -----------------------------------------------------------------------------
// Compatibility rules
// -----------------------------------------------------------------------------

export function RulesPanel() {
  const { t, nameOf, locale } = useIntelligenceLanguage();
  const canApprove = useCan("products.approve_intelligence");
  const list = useListState();
  const [scope, setScope] = React.useState<RuleScope | "">("");
  const [effect, setEffect] = React.useState<RuleEffect | "">("");
  const [status, setStatus] = React.useState<RuleStatus | "">("");
  const query = useCompatibilityRules({ ...list.query, scope: scope || undefined, effect: effect || undefined, status: status || undefined });
  const [editing, setEditing] = React.useState<CompatibilityRule | "new" | null>(null);
  const [deciding, setDeciding] = React.useState<CompatibilityRule | null>(null);
  const title = (rule: CompatibilityRule) =>
    rule.skinType ? t.compatibility.ruleSkinType(nameOf(rule.left), nameOf(rule.skinType)) : t.compatibility.rule(nameOf(rule.left), nameOf(rule.right));

  const filter = <T extends string>(label: string, value: T | "", options: readonly T[], names: Record<T, string>, onChange: (value: T | "") => void) => (
    <FilterSelect
      label={label}
      value={value}
      onChange={(event) => {
        onChange(event.target.value as T | "");
        list.setPage(1);
      }}
    >
      <option value="">{t.common.all}</option>
      {options.map((option) => (
        <option key={option} value={option}>{names[option]}</option>
      ))}
    </FilterSelect>
  );

  return (
    <div className="flex flex-col gap-4">
      <ListToolbar list={list} addLabel={t.library.add.rules} onAdd={() => setEditing("new")}>
        {filter(t.library.scope, scope, SCOPES, t.scope, setScope)}
        {filter(t.library.effect, effect, EFFECTS, t.outcome, setEffect)}
        {filter(t.list.review, status, ["DRAFT", "APPROVED"] as const, t.ruleStatus, setStatus)}
      </ListToolbar>
      <LibraryTable
        label={t.library.tabs.rules}
        query={query}
        items={query.data?.items}
        rowName={title}
        onEdit={setEditing}
        page={list.page}
        onPage={list.setPage}
        totalPages={query.data?.pagination.totalPages}
        extraActions={
          canApprove
            ? (rule) => (
                <BrandButton
                  variant={rule.status === "APPROVED" ? "outline" : "violet"}
                  size="xs"
                  disabled={rule.status === "DRAFT" && !rule.isActive}
                  aria-label={`${rule.status === "APPROVED" ? t.library.withdraw : t.library.approve}: ${title(rule)}`}
                  onClick={() => setDeciding(rule)}
                >
                  {rule.status === "APPROVED" ? t.library.withdraw : t.library.approve}
                </BrandButton>
              )
            : undefined
        }
        columns={[
          {
            header: t.library.tabs.rules,
            cell: (rule) => (
              <span className="flex max-w-md flex-col gap-1">
                <span className="font-semibold">{title(rule)}</span>
                <span dir="auto" className="text-[11px] text-muted-foreground">{locale === "ar" ? (rule.reasonAr ?? rule.reasonEn) : rule.reasonEn}</span>
              </span>
            ),
          },
          { header: t.library.scope, cell: (rule) => t.scope[rule.scope] },
          { header: t.library.effect, cell: (rule) => <OutcomeBadge outcome={rule.effect} /> },
          {
            header: t.common.status,
            cell: (rule) => (
              <span className="flex flex-wrap gap-1">
                <StatusBadge variant={rule.status === "APPROVED" ? "active" : "draft"}>{t.ruleStatus[rule.status]}</StatusBadge>
                {rule.isActive ? null : <ActiveBadge isActive={false} />}
              </span>
            ),
          },
        ]}
      />
      {editing ? <RuleDialog rule={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
      {deciding ? <RuleDecisionDialog rule={deciding} title={title(deciding)} onClose={() => setDeciding(null)} /> : null}
    </div>
  );
}

function RuleDecisionDialog({ rule, title, onClose }: { rule: CompatibilityRule; title: string; onClose: () => void }) {
  const { t, locale } = useIntelligenceLanguage();
  const client = useQueryClient();
  const approving = rule.status === "DRAFT";
  const mutation = useMutation({
    mutationFn: () => setCompatibilityRuleStatus(rule.id, approving ? "approve" : "withdraw", rule.version),
    onSuccess: ({ impact }) => {
      notifySuccess(impact.approvalsWithdrawn > 0 ? t.library.impact(impact.approvalsWithdrawn) : t.common.saved);
      onClose();
    },
    onSettled: () => client.invalidateQueries({ queryKey: adminKeys.productIntelligence.all }),
  });
  return (
    <ModalDialog
      isOpen
      onClose={onClose}
      title={approving ? t.library.approveTitle : t.library.withdrawTitle}
      description={title}
      closeLabel={t.common.close}
      footer={
        <>
          <BrandButton variant="outline" size="sm" disabled={mutation.isPending} onClick={onClose}>{t.common.cancel}</BrandButton>
          <BrandButton size="sm" isLoading={mutation.isPending} onClick={() => mutation.mutate()}>{approving ? t.library.approve : t.library.withdraw}</BrandButton>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-xs leading-relaxed text-foreground/80">
        <p>{approving ? t.library.approveBody : t.library.withdrawBody}</p>
        {mutation.error ? <FormAlert>{errorText(mutation.error, t, locale)}</FormAlert> : null}
      </div>
    </ModalDialog>
  );
}

interface Side {
  type: "INGREDIENT" | "GROUP";
  item: Named | null;
}
interface RuleValues {
  scope: RuleScope;
  effect: RuleEffect;
  left: Side;
  right: Side;
  skinTypeId: string;
  reasonEn: string;
  reasonAr: string;
  sourceReference: string;
  isActive: boolean;
}

function RuleDialog({ rule, onClose }: { rule: CompatibilityRule | null; onClose: () => void }) {
  const { t, nameOf } = useIntelligenceLanguage();
  const options = useIntelligenceOptions();
  const activeId = React.useId();
  const save = useLibrarySave((values: RuleValues) => {
    const content = {
      effect: values.effect,
      reasonEn: values.reasonEn.trim(),
      reasonAr: orNull(values.reasonAr),
      sourceReference: orNull(values.sourceReference),
      isActive: values.isActive,
    };
    if (rule) return updateCompatibilityRule(rule.id, rule.version, content);
    const skin = values.scope === "SKIN_TYPE";
    const side = ({ type, item }: Side) => ({ type, id: item?.id ?? "" });
    return createCompatibilityRule({
      ...content,
      scope: values.scope,
      left: side(values.left),
      right: skin ? null : side(values.right),
      skinTypeId: skin ? values.skinTypeId : null,
    });
  }, t.common.saved);
  const form = useEntryForm<RuleValues>(
    {
      scope: rule?.scope ?? "SAME_ROUTINE",
      effect: rule?.effect ?? "WARN",
      left: { type: rule?.left.type ?? "INGREDIENT", item: rule?.left ?? null },
      right: { type: rule?.right?.type ?? "INGREDIENT", item: rule?.right ?? null },
      skinTypeId: rule?.skinType?.id ?? "",
      reasonEn: rule?.reasonEn ?? "",
      reasonAr: rule?.reasonAr ?? "",
      sourceReference: rule?.sourceReference ?? "",
      isActive: rule?.isActive ?? true,
    },
    (values, copy) => {
      const skin = values.scope === "SKIN_TYPE";
      const same = values.left.item && values.left.type === values.right.type && values.left.item.id === values.right.item?.id;
      return {
        left: values.left.item ? undefined : copy.validation.required,
        right: skin ? undefined : !values.right.item ? copy.validation.required : same ? copy.validation.twoSides : undefined,
        skinTypeId: skin && !values.skinTypeId ? copy.validation.required : undefined,
        reasonEn: required(values.reasonEn, copy),
      };
    },
    save,
    onClose
  );
  const { values, errors, set } = form;
  /** What a rule is about never changes; an approved rule cannot change at all until it is withdrawn. */
  const locked = rule?.status === "APPROVED";

  return (
    <EntryDialog title={rule ? t.common.edit : t.library.add.rules} form={form} locked={locked} onClose={onClose}>
      <FormAlert tone="info">{locked ? t.library.approvedLocked : t.library.draftNote}</FormAlert>
      <SelectField label={t.library.scope} value={values.scope} disabled={Boolean(rule)} onChange={(scope) => set({ scope: scope as RuleScope })}>
        {SCOPES.map((scope) => (
          <option key={scope} value={scope}>{t.scope[scope]}</option>
        ))}
      </SelectField>
      <SideField label={t.library.left} value={values.left} error={errors.left} disabled={Boolean(rule)} onChange={(left) => set({ left })} />
      {values.scope === "SKIN_TYPE" ? (
        <SelectField label={t.library.skinType} required value={values.skinTypeId} error={errors.skinTypeId} disabled={Boolean(rule)} onChange={(skinTypeId) => set({ skinTypeId })}>
          <option value="">{t.library.chooseSkinType}</option>
          {options.data?.skinTypes.map((type) => (
            <option key={type.id} value={type.id}>{nameOf(type)}</option>
          ))}
        </SelectField>
      ) : (
        <SideField label={t.library.right} value={values.right} error={errors.right} disabled={Boolean(rule)} onChange={(right) => set({ right })} />
      )}
      <SelectField label={t.library.effect} value={values.effect} disabled={locked} onChange={(effect) => set({ effect: effect as RuleEffect })}>
        {EFFECTS.map((effect) => (
          <option key={effect} value={effect}>{t.outcome[effect]}</option>
        ))}
      </SelectField>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t.library.reasonEn} required dir="ltr" multiline maxLength={1000} disabled={locked} value={values.reasonEn} error={errors.reasonEn} onChange={(reasonEn) => set({ reasonEn })} />
        <TextField label={t.library.reasonAr} dir="rtl" multiline maxLength={1000} disabled={locked} value={values.reasonAr} error={errors.reasonAr} onChange={(reasonAr) => set({ reasonAr })} />
      </div>
      <TextField label={t.library.source} hint={t.library.sourceHint} maxLength={500} disabled={locked} value={values.sourceReference} onChange={(sourceReference) => set({ sourceReference })} />
      {locked ? null : <ToggleSwitch id={activeId} checked={values.isActive} onChange={(isActive) => set({ isActive })} label={t.common.active} />}
    </EntryDialog>
  );
}

function SideField({ label, value, onChange, error, disabled }: { label: string; value: Side; onChange: (value: Side) => void; error?: string; disabled?: boolean }) {
  const { t, nameOf } = useIntelligenceLanguage();
  const options = useIntelligenceOptions();
  return (
    <fieldset disabled={disabled} className="flex flex-col gap-2 rounded-lg border border-border p-3">
      <legend className="px-1 text-xs font-semibold text-foreground">{label}</legend>
      <select
        aria-label={`${t.library.sideType}: ${label}`}
        value={value.type}
        onChange={(event) => onChange({ type: event.target.value as Side["type"], item: null })}
        className="h-8 w-fit rounded-md border border-border bg-card px-2 text-xs"
      >
        <option value="INGREDIENT">{t.library.ingredient}</option>
        <option value="GROUP">{t.library.group}</option>
      </select>
      {value.item && (value.type === "INGREDIENT" || disabled) ? (
        <p className="flex items-center gap-2 text-xs font-medium text-foreground">
          <span className="flex-1">{nameOf(value.item)}</span>
          {disabled ? null : <RemoveButton name={nameOf(value.item)} onClick={() => onChange({ ...value, item: null })} />}
        </p>
      ) : value.type === "INGREDIENT" ? (
        <IngredientPicker excluded={[]} onPick={(item) => onChange({ type: "INGREDIENT", item })} />
      ) : (
        <select
          aria-label={`${t.library.group}: ${label}`}
          value={value.item?.id ?? ""}
          onChange={(event) => onChange({ type: "GROUP", item: options.data?.ingredientGroups.find((group) => group.id === event.target.value) ?? null })}
          className="h-9 rounded-lg border border-border bg-card px-3 text-xs"
        >
          <option value="">{t.library.chooseGroup}</option>
          {options.data?.ingredientGroups.map((group) => (
            <option key={group.id} value={group.id}>{nameOf(group)}</option>
          ))}
        </select>
      )}
      {error ? <p role="alert" className="text-[11px] font-medium text-destructive">{error}</p> : null}
    </fieldset>
  );
}

// -----------------------------------------------------------------------------
// Templates
// -----------------------------------------------------------------------------

export function TemplatesPanel() {
  const { t } = useIntelligenceLanguage();
  const list = useListState();
  const query = useTemplates(list.query);
  const [editing, setEditing] = React.useState<IntelligenceTemplate | "new" | null>(null);
  return (
    <div className="flex flex-col gap-4">
      <ListToolbar list={list} addLabel={t.library.add.templates} onAdd={() => setEditing("new")} />
      <LibraryTable
        label={t.library.tabs.templates}
        query={query}
        items={query.data?.items}
        rowName={(item) => item.name}
        onEdit={setEditing}
        page={list.page}
        onPage={list.setPage}
        totalPages={query.data?.pagination.totalPages}
        columns={[
          {
            header: t.library.templateName,
            cell: (item) => (
              <span className="flex flex-col">
                <span dir="auto" className="font-semibold">{item.name}</span>
                <span dir="auto" className="text-[11px] text-muted-foreground">{item.description}</span>
              </span>
            ),
          },
          { header: t.library.templateFields, cell: (item) => t.library.fieldCount(Object.keys(item.fields).length) },
          { header: t.common.status, cell: (item) => <ActiveBadge isActive={item.isActive} /> },
        ]}
      />
      {editing ? <TemplateDialog template={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

interface TemplateValues {
  name: string;
  description: string;
  isActive: boolean;
  fields: Partial<Record<IntelligenceField, unknown>>;
}

function TemplateDialog({ template, onClose }: { template: IntelligenceTemplate | null; onClose: () => void }) {
  const { t } = useIntelligenceLanguage();
  const options = useIntelligenceOptions();
  const activeId = React.useId();
  const save = useLibrarySave((values: TemplateValues) => {
    const input = {
      name: values.name.trim(),
      description: orNull(values.description),
      isActive: values.isActive,
      fields: values.fields as IntelligenceTemplate["fields"],
    };
    return template ? updateTemplate(template.id, template.version, input) : createTemplate(input);
  }, t.common.saved);
  const form = useEntryForm<TemplateValues>(
    { name: template?.name ?? "", description: template?.description ?? "", isActive: template?.isActive ?? true, fields: template?.fields ?? {} },
    (values, copy) => {
      const chosen = Object.values(values.fields);
      return { name: required(values.name, copy), fields: chosen.length > 0 && chosen.every(hasValue) ? undefined : copy.validation.required };
    },
    save,
    onClose
  );
  const { values, errors, set } = form;
  const used = TEMPLATE_FIELDS.filter((field) => field in values.fields);
  const unused = TEMPLATE_FIELDS.filter((field) => !(field in values.fields));
  const setField = (field: IntelligenceField, value: unknown) => set({ fields: { ...values.fields, [field]: value } });

  return (
    <EntryDialog title={template ? t.common.editItem(template.name) : t.library.add.templates} description={t.library.templateHint} form={form} onClose={onClose} wide>
      <TextField label={t.library.templateName} required maxLength={150} value={values.name} error={errors.name} onChange={(name) => set({ name })} />
      <TextField label={t.library.templateDescription} maxLength={500} value={values.description} onChange={(description) => set({ description })} />
      <fieldset className="flex min-w-0 flex-col gap-3">
        <legend className="mb-2 text-xs font-semibold text-foreground">{t.library.templateFields}</legend>
        {used.map((field) => (
          <div key={field} role="group" aria-label={t.fields[field]} className="flex items-start gap-2 rounded-lg border border-border p-3">
            <div className="min-w-0 flex-1">
              <FieldControl field={field} value={values.fields[field]} onChange={(value) => setField(field, value)} options={options.data} />
            </div>
            <RemoveButton
              name={t.fields[field]}
              onClick={() => set({ fields: Object.fromEntries(Object.entries(values.fields).filter(([key]) => key !== field)) })}
            />
          </div>
        ))}
        {unused.length > 0 ? (
          <label className="flex flex-wrap items-center gap-2 text-xs font-medium text-foreground">
            <PlusIcon className="size-3.5" aria-hidden="true" />
            {t.bulk.addField}
            <select
              value=""
              onChange={(event) => event.target.value && setField(event.target.value as IntelligenceField, initialValue(event.target.value as IntelligenceField))}
              className="h-8 rounded-md border border-border bg-card px-2 text-xs"
            >
              <option value="">—</option>
              {unused.map((field) => (
                <option key={field} value={field}>{t.fields[field]}</option>
              ))}
            </select>
          </label>
        ) : null}
        {errors.fields ? <p role="alert" className="text-[11px] font-medium text-destructive">{errors.fields}</p> : null}
      </fieldset>
      <ToggleSwitch id={activeId} checked={values.isActive} onChange={(isActive) => set({ isActive })} label={t.common.active} />
    </EntryDialog>
  );
}

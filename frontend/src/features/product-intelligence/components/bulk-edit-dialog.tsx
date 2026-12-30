"use client";

import * as React from "react";
import { PlusIcon } from "lucide-react";
import { FormField, fieldClass } from "@/components/shared/form-fields";
import { BrandButton } from "@/design-system/components/buttons";
import { StatusBadge } from "@/design-system/components/badges";
import { ModalDialog } from "@/design-system/components/modals";
import { cn } from "@/lib/utils";
import type { BulkOp, BulkOperation, BulkPreview, BulkResult, ChangeSource, FillMode, IntelligenceField } from "@/types/product-intelligence";
import { useBulkChange, useIntelligenceOptions } from "../hooks/use-product-intelligence";
import { LocalizedArea, useIntelligenceLanguage } from "../language";
import { STATE_FIELDS, errorText, isListField, serverMessage } from "../utils/state";
import { FieldControl, hasValue, initialValue, useDescribeValue } from "./field-control";
import { CheckboxField, FormAlert, IngredientNamesProvider, LoadError, ProductPicker, RemoveButton, type PickedProduct } from "./shared";

/** Same limit as the API. */
export const MAX_BULK_PRODUCTS = 100;

interface Props {
  products: Array<{ id: string; name: string }>;
  /** Opened from one product: only templates and copying are offered, because its fields are edited on the page itself. */
  single?: boolean;
  onClose: () => void;
  onApplied?: (result: BulkResult) => void;
}

/** Choose a change → see what it does to every product → confirm → see the result per product. Only the last step writes. */
export function BulkEditDialog(props: Props) {
  return (
    <LocalizedArea>
      <IngredientNamesProvider>
        <BulkEditSteps {...props} />
      </IngredientNamesProvider>
    </LocalizedArea>
  );
}

type SourceType = ChangeSource["type"];

/** True when the change can replace or empty something that is already filled in; the API asks for an extra confirmation then. */
export function overwrites(source: ChangeSource): boolean {
  return source.type === "OPERATIONS" ? source.operations.some((o) => o.op !== "SET" && o.op !== "ADD") : source.mode === "OVERWRITE";
}

function BulkEditSteps({ products, single = false, onClose, onApplied }: Props) {
  const { t, locale } = useIntelligenceLanguage();
  const options = useIntelligenceOptions();
  const { preview, apply } = useBulkChange(products.map((product) => product.id));
  const [type, setType] = React.useState<SourceType>(single ? "TEMPLATE" : "OPERATIONS");
  const [operations, setOperations] = React.useState<BulkOperation[]>([]);
  const [templateId, setTemplateId] = React.useState("");
  const [copyFrom, setCopyFrom] = React.useState<PickedProduct | null>(null);
  const [mode, setMode] = React.useState<FillMode>("FILL_EMPTY");
  const [includeProductFacts, setIncludeFacts] = React.useState(false);
  const [confirmed, setConfirmed] = React.useState(false);
  const [confirmedOverwrite, setConfirmedOverwrite] = React.useState(false);
  /** The exact change that was previewed. Applying uses this, never the live form. */
  const [previewed, setPreviewed] = React.useState<ChangeSource | null>(null);

  const source = buildSource();
  function buildSource(): ChangeSource | null {
    if (type === "TEMPLATE") return templateId ? { type, templateId, mode } : null;
    if (type === "PRODUCT") return copyFrom ? { type, productId: copyFrom.id, mode, includeProductFacts } : null;
    const complete = operations.length > 0 && operations.every((o) => o.op === "CLEAR" || hasValue(o.value));
    return complete ? { type, operations: operations.map((o) => (o.op === "CLEAR" ? { op: o.op, field: o.field } : o)) } : null;
  }

  const items = (preview.data?.items ?? []).filter((item) => item.changes.length > 0 && item.problems.length === 0);
  const needsOverwrite = previewed !== null && overwrites(previewed);
  const step = apply.data ? "result" : preview.data && previewed ? "preview" : "choose";
  const nameById = new Map(products.map((product) => [product.id, product.name]));
  const busy = preview.isPending || apply.isPending;

  function back() {
    preview.reset();
    apply.reset();
    setPreviewed(null);
    setConfirmed(false);
    setConfirmedOverwrite(false);
  }

  return (
    <ModalDialog
      isOpen
      onClose={busy ? () => undefined : onClose}
      title={single ? t.bulk.singleTitle : t.bulk.title}
      description={t.bulk.description(products.length)}
      maxWidth="4xl"
      closeLabel={t.common.close}
      footer={
        step === "result" ? (
          <BrandButton size="sm" onClick={onClose}>{t.bulk.done}</BrandButton>
        ) : step === "preview" ? (
          <>
            <BrandButton variant="outline" size="sm" disabled={busy} onClick={back}>{t.bulk.back}</BrandButton>
            <BrandButton
              size="sm"
              isLoading={apply.isPending}
              disabled={items.length === 0 || !confirmed || (needsOverwrite && !confirmedOverwrite)}
              onClick={() =>
                previewed &&
                apply.mutate(
                  {
                    items: items.map(({ productId, expectedVersion }) => ({ productId, expectedVersion })),
                    source: previewed,
                    confirmOverwrite: needsOverwrite,
                  },
                  { onSuccess: onApplied }
                )
              }
            >
              {t.bulk.apply(items.length)}
            </BrandButton>
          </>
        ) : (
          <>
            <BrandButton variant="outline" size="sm" disabled={busy} onClick={onClose}>{t.common.cancel}</BrandButton>
            <BrandButton
              size="sm"
              isLoading={preview.isPending}
              disabled={!source}
              onClick={() => source && preview.mutate(source, { onSuccess: () => setPreviewed(source) })}
            >
              {t.bulk.preview}
            </BrandButton>
          </>
        )
      }
    >
      {step === "result" && apply.data ? (
        <ResultStep result={apply.data} nameById={nameById} />
      ) : step === "preview" && preview.data ? (
        <div className="flex flex-col gap-4">
          <PreviewStep preview={preview.data} options={options.data} />
          {items.length > 0 ? (
            <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
              <CheckboxField label={t.bulk.confirm(items.length)} checked={confirmed} onChange={setConfirmed} disabled={busy} />
              {needsOverwrite ? (
                <CheckboxField label={t.bulk.confirmOverwrite} checked={confirmedOverwrite} onChange={setConfirmedOverwrite} disabled={busy} />
              ) : null}
            </div>
          ) : null}
          {apply.error ? <FormAlert>{errorText(apply.error, t, locale)}</FormAlert> : null}
        </div>
      ) : options.error && !options.data ? (
        <LoadError error={options.error} onRetry={() => options.refetch()} compact />
      ) : (
        <fieldset disabled={busy} className="flex min-w-0 flex-col gap-5">
          <SegmentedChoice
            label={t.bulk.source}
            value={type}
            onChange={setType}
            options={(single ? (["TEMPLATE", "PRODUCT"] as const) : (["OPERATIONS", "TEMPLATE", "PRODUCT"] as const)).map((value) => ({
              value,
              label: t.bulk.sources[value],
            }))}
          />
          {type === "OPERATIONS" ? (
            <OperationsForm value={operations} onChange={setOperations} options={options.data} />
          ) : (
            <>
              {type === "TEMPLATE" ? (
                <FormField id="bulk-template" label={t.bulk.template}>
                  <select id="bulk-template" value={templateId} onChange={(event) => setTemplateId(event.target.value)} className={fieldClass}>
                    <option value="">{t.bulk.chooseTemplate}</option>
                    {(options.data?.templates ?? []).map((template) => (
                      <option key={template.id} value={template.id}>{template.name}</option>
                    ))}
                  </select>
                  {options.data?.templates.length === 0 ? <p className="text-[11px] text-muted-foreground">{t.bulk.noTemplates}</p> : null}
                </FormField>
              ) : (
                <div className="flex flex-col gap-2">
                  <p className="text-xs font-semibold text-foreground">{t.bulk.copyFrom}</p>
                  {copyFrom ? (
                    <p className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-medium">
                      <span className="flex-1">{copyFrom.name}</span>
                      <RemoveButton name={copyFrom.name} onClick={() => setCopyFrom(null)} />
                    </p>
                  ) : (
                    <ProductPicker excluded={single ? products.map((product) => product.id) : []} onPick={setCopyFrom} />
                  )}
                  <CheckboxField label={t.bulk.facts} hint={t.bulk.factsHint} checked={includeProductFacts} onChange={setIncludeFacts} />
                </div>
              )}
              <SegmentedChoice
                label={t.bulk.mode}
                value={mode}
                onChange={setMode}
                options={(["FILL_EMPTY", "OVERWRITE"] as const).map((value) => ({ value, label: t.bulk.modes[value] }))}
              />
            </>
          )}
          {preview.error ? <FormAlert>{errorText(preview.error, t, locale)}</FormAlert> : null}
        </fieldset>
      )}
    </ModalDialog>
  );
}

function SegmentedChoice<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (value: T) => void; options: Array<{ value: T; label: string }> }) {
  const name = React.useId();
  return (
    <fieldset>
      <legend className="mb-2 text-xs font-semibold text-foreground">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className={cn(
              "cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-medium has-focus-visible:ring-2 has-focus-visible:ring-ring",
              value === option.value ? "border-primary/40 bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"
            )}
          >
            <input type="radio" name={name} checked={value === option.value} onChange={() => onChange(option.value)} className="sr-only" />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function OperationsForm({ value, onChange, options }: { value: BulkOperation[]; onChange: (value: BulkOperation[]) => void; options: ReturnType<typeof useIntelligenceOptions>["data"] }) {
  const { t } = useIntelligenceLanguage();
  const unused = STATE_FIELDS.filter((field) => !value.some((operation) => operation.field === field));
  const update = (index: number, change: Partial<BulkOperation>) => onChange(value.map((item, i) => (i === index ? { ...item, ...change } : item)));
  return (
    <div className="flex flex-col gap-4">
      {value.length === 0 ? <p className="text-[11px] text-muted-foreground">{t.bulk.noFields}</p> : null}
      {value.map((operation, index) => {
        const { field, op } = operation;
        const ops: BulkOp[] = isListField(field) ? ["ADD", "REMOVE", "REPLACE", "CLEAR"] : ["SET", "CLEAR"];
        return (
          <div key={field} role="group" aria-label={t.fields[field]} className="flex flex-col gap-3 rounded-lg border border-border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex-1 text-xs font-semibold text-foreground">{t.fields[field]}</span>
              <select
                aria-label={`${t.bulk.operation}: ${t.fields[field]}`}
                value={op}
                onChange={(event) => update(index, { op: event.target.value as BulkOp })}
                className="h-8 rounded-md border border-border bg-card px-2 text-xs"
              >
                {ops.map((item) => (
                  <option key={item} value={item}>{t.op[item]}</option>
                ))}
              </select>
              <RemoveButton name={t.fields[field]} onClick={() => onChange(value.filter((item) => item !== operation))} />
            </div>
            {op === "CLEAR" ? null : (
              <FieldControl field={field} value={operation.value} onChange={(next) => update(index, { value: next })} options={options} label={t.bulk.value} />
            )}
          </div>
        );
      })}
      {unused.length > 0 && value.length < 25 ? (
        <label className="flex flex-wrap items-center gap-2 text-xs font-medium text-foreground">
          <PlusIcon className="size-3.5" aria-hidden="true" />
          {t.bulk.addField}
          <select
            value=""
            onChange={(event) => {
              const field = event.target.value as IntelligenceField;
              if (field) onChange([...value, { field, op: isListField(field) ? "ADD" : "SET", value: initialValue(field) }]);
            }}
            className="h-8 rounded-md border border-border bg-card px-2 text-xs"
          >
            <option value="">—</option>
            {unused.map((field) => (
              <option key={field} value={field}>{t.fields[field]}</option>
            ))}
          </select>
        </label>
      ) : null}
    </div>
  );
}

function PreviewStep({ preview, options }: { preview: BulkPreview; options: ReturnType<typeof useIntelligenceOptions>["data"] }) {
  const { t, locale } = useIntelligenceLanguage();
  const describe = useDescribeValue(options);
  const { summary } = preview;
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(["willChange", "unchanged", "withProblems", "approvalsWithdrawn"] as const).map((key) => (
          <div key={key} className="rounded-lg border border-border bg-muted/20 p-3">
            <dt className="text-[11px] text-muted-foreground">{t.bulk.summary[key]}</dt>
            <dd className="text-lg font-bold tabular-nums text-foreground">{summary[key]}</dd>
          </div>
        ))}
      </dl>
      {summary.willChange === 0 ? <FormAlert tone="info">{t.bulk.nothing}</FormAlert> : null}
      {summary.withProblems > 0 && summary.willChange > 0 ? <FormAlert tone="warning">{t.bulk.problemsSkipped}</FormAlert> : null}
      <ul aria-label={t.bulk.preview} className="flex flex-col gap-3">
        {preview.items.map((item) => (
          <li key={item.productId} className="rounded-lg border border-border p-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex-1 font-semibold text-foreground">{item.name ?? item.productId}</span>
              {item.withdrawsApproval && item.problems.length === 0 ? <StatusBadge variant="pending">{t.bulk.withdraws}</StatusBadge> : null}
              {item.changes.length === 0 && item.problems.length === 0 ? <span className="text-muted-foreground">{t.bulk.unchanged}</span> : null}
            </div>
            {item.problems.map((problem) => (
              <p key={`${problem.path}-${problem.message}`} dir="auto" className="mt-1 font-medium text-destructive">
                {t.fields[problem.path as IntelligenceField] ? `${t.fields[problem.path as IntelligenceField]}: ` : ""}
                {serverMessage(problem.message, locale)}
              </p>
            ))}
            {item.changes.length > 0 ? (
              <table className="mt-2 w-full table-fixed text-start">
                <thead className="text-[10px] text-muted-foreground">
                  <tr>
                    <th scope="col" className="w-1/4 py-1 text-start font-medium">{t.bulk.field}</th>
                    <th scope="col" className="py-1 text-start font-medium">{t.bulk.before}</th>
                    <th scope="col" className="py-1 text-start font-medium">{t.bulk.after}</th>
                  </tr>
                </thead>
                <tbody>
                  {item.changes.map((change) => (
                    <tr key={change.field} className="border-t border-border/50 align-top">
                      <th scope="row" className="py-1 pe-2 text-start font-medium text-foreground">{t.fields[change.field]}</th>
                      <td dir="auto" className="break-words py-1 pe-2 text-muted-foreground">{describe(change.field, change.before)}</td>
                      <td dir="auto" className="break-words py-1 text-foreground">{describe(change.field, change.after)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ResultStep({ result, nameById }: { result: BulkResult; nameById: Map<string, string> }) {
  const { t, locale } = useIntelligenceLanguage();
  const { updated, unchanged, failed } = result.summary;
  return (
    <div className="flex flex-col gap-4">
      <p role="status" className="text-sm font-semibold text-foreground">{t.bulk.resultSummary(updated, unchanged, failed)}</p>
      <ul className="divide-y divide-border/60 rounded-lg border border-border">
        {result.results.map((item) => (
          <li key={item.productId} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
            <span className="flex-1 font-medium text-foreground">{nameById.get(item.productId) ?? item.productId}</span>
            <StatusBadge variant={item.status === "UPDATED" ? "active" : item.status === "FAILED" ? "suspended" : "draft"}>
              {t.bulk.results[item.status]}
            </StatusBadge>
            {item.error ? <p dir="auto" className="w-full text-destructive">{serverMessage(item.error.message, locale)}</p> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

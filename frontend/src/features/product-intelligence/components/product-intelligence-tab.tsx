"use client";

import * as React from "react";
import { useMutation } from "@tanstack/react-query";
import {
  AlertTriangleIcon,
  CalendarClockIcon,
  CopyIcon,
  DropletIcon,
  FlaskConicalIcon,
  LinkIcon,
  PlusCircleIcon,
  ShapesIcon,
  SlidersHorizontalIcon,
  SplitIcon,
  type LucideIcon,
} from "lucide-react";
import { useCan } from "@/components/shared/can";
import { SkeletonCard } from "@/components/ui/loading";
import { BrandButton } from "@/design-system/components/buttons";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { StatusBadge } from "@/design-system/components/badges";
import { notifySuccess } from "@/lib/notify";
import { replaceProductRelations, updateProductIntelligence } from "@/services/api/product-intelligence.api";
import type { IntelligenceField, IntelligenceState, ProductIntelligence, RelatedProduct } from "@/types/product-intelligence";
import { useAdoptProduct, useIntelligenceOptions, useProductIntelligence } from "../hooks/use-product-intelligence";
import { LanguageToggle, LocalizedArea, useIntelligenceLanguage } from "../language";
import { affectsSafety, errorText, isStaleError, serverFieldErrors, toChanges, validateState, withField, type FieldErrors } from "../utils/state";
import { BulkEditDialog } from "./bulk-edit-dialog";
import { FieldControl } from "./field-control";
import { RelationsEditor, type RelationDraft } from "./relations-editor";
import { CompletenessPanel, ReviewPanel } from "./review-panel";
import { FormAlert, IngredientNamesProvider, LoadError, OutcomeBadge, useIngredientNames } from "./shared";

export function ProductIntelligenceTab({ productId, isDeleted }: { productId: string; isDeleted: boolean }) {
  const { t } = useIntelligenceLanguage();
  const query = useProductIntelligence(productId);
  const { data } = query;
  const known = React.useMemo(() => (data ? [...data.labels.ingredients, ...data.labels.allergens] : []), [data]);

  return (
    <LocalizedArea className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-xs leading-relaxed text-muted-foreground">{t.tab.intro}</p>
        <LanguageToggle />
      </div>
      {query.isPending ? (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]" aria-busy="true" role="status" aria-label={t.common.loading}>
          <SkeletonCard className="h-96" />
          <SkeletonCard className="h-72" />
        </div>
      ) : !data ? (
        <LoadError error={query.error} onRetry={() => query.refetch()} />
      ) : (
        <IngredientNamesProvider initial={known}>
          <Editor data={data} readOnly={isDeleted} reload={async () => (await query.refetch()).data} />
        </IngredientNamesProvider>
      )}
    </LocalizedArea>
  );
}

interface Draft {
  state: IntelligenceState;
  similar: RelationDraft[];
  complementary: RelationDraft[];
}
const toDraft = (data: ProductIntelligence): Draft => ({
  state: data.intelligence,
  similar: data.relations.similar,
  complementary: data.relations.complementary,
});
const relationsKey = (list: Array<RelationDraft | RelatedProduct>) =>
  list.map((entry) => `${entry.product.id}:${entry.priority}:${entry.isActive}`).sort().join();
const toRelationInput = (list: RelationDraft[]) =>
  list.map(({ product, priority, isActive }) => ({ productId: product.id, priority, isActive }));

function Editor({ data, readOnly, reload }: { data: ProductIntelligence; readOnly: boolean; reload: () => Promise<ProductIntelligence | undefined> }) {
  const language = useIntelligenceLanguage();
  const { t, locale, nameOf } = language;
  const canUpdate = useCan("products.update") && !readOnly;
  const options = useIntelligenceOptions();
  const names = useIngredientNames();
  const adoptInCache = useAdoptProduct();
  /** The version being edited. It only moves on when the admin saves, or when there is nothing unsaved to lose. */
  const [base, setBase] = React.useState(data);
  const [draft, setDraft] = React.useState(() => toDraft(data));
  const [showErrors, setShowErrors] = React.useState(false);
  const [serverErrors, setServerErrors] = React.useState<FieldErrors>({});
  const [filling, setFilling] = React.useState(false);

  const changes = toChanges(base.intelligence, draft.state);
  const stateDirty = Object.keys(changes).length > 0;
  const relationsDirty =
    relationsKey(draft.similar) !== relationsKey(base.relations.similar) ||
    relationsKey(draft.complementary) !== relationsKey(base.relations.complementary);
  const isDirty = stateDirty || relationsDirty;
  const newer = data.review.version !== base.review.version;

  function adopt(next: ProductIntelligence) {
    setBase(next);
    setDraft(toDraft(next));
    setShowErrors(false);
    setServerErrors({});
  }

  const save = useMutation({
    mutationFn: async () => {
      let current = base;
      if (stateDirty) {
        current = await updateProductIntelligence(base.product.id, base.review.version, changes);
        // The first half is saved now; if the second half fails, only the related products are still unsaved.
        setBase(current);
        setDraft((kept) => ({ ...kept, state: current.intelligence }));
        adoptInCache(current);
      }
      if (relationsDirty) {
        current = await replaceProductRelations(base.product.id, current.review.version, {
          similar: toRelationInput(draft.similar),
          complementary: toRelationInput(draft.complementary),
        });
      }
      return current;
    },
    onSuccess: (saved) => {
      adopt(saved);
      adoptInCache(saved);
      notifySuccess(t.common.saved);
    },
    onError: (error) => setServerErrors(serverFieldErrors(error, locale)),
  });

  // Fresh data arrived and nothing would be lost: continue from it. This is the documented "adjust state while rendering" pattern.
  if (data !== base && !isDirty && !save.isPending) adopt(data);

  React.useEffect(() => {
    if (!isDirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  const localErrors = validateState(draft.state, (id) => names.get(id)?.isAllergen === true, t);
  const errors: FieldErrors = { ...serverErrors, ...(showErrors ? localErrors : {}) };
  const stale = (newer && isDirty && !save.isPending) || isStaleError(save.error);

  function change<K extends IntelligenceField>(field: K, value: IntelligenceState[K]) {
    setDraft((current) => ({ ...current, state: withField(current.state, field, value, options.data?.routineSteps) }));
    setServerErrors((current) => ({ ...current, [field]: undefined }));
  }
  function submit() {
    if (Object.keys(localErrors).length > 0) return setShowErrors(true);
    setServerErrors({});
    save.mutate();
  }
  const reloadLatest = async () => {
    const latest = await reload();
    if (!latest) return;
    save.reset();
    adopt(latest);
  };

  const field = (name: IntelligenceField) => (
    <FieldControl
      key={name}
      field={name}
      value={draft.state[name]}
      onChange={(value) => change(name, value)}
      options={options.data}
      error={errors[name]}
      extraOption={name === "routineStepId" ? base.labels.routineStep : null}
    />
  );
  const pair = "grid gap-4 md:grid-cols-2";
  const linked = [base.product.id, ...draft.similar.map((r) => r.product.id), ...draft.complementary.map((r) => r.product.id)];
  const withdraws =
    stateDirty && affectsSafety(base.intelligence, draft.state) && (base.review.status === "APPROVED" || base.review.status === "PENDING_REVIEW");
  const { product } = data;

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
      <form
        noValidate
        aria-label={t.tabs.intelligence}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        className="flex min-w-0 flex-col gap-6"
      >
        {readOnly ? <FormAlert tone="info">{t.tab.deleted}</FormAlert> : !canUpdate ? <FormAlert tone="info">{t.common.readOnly}</FormAlert> : null}
        {options.error && !options.data ? <LoadError error={options.error} onRetry={() => options.refetch()} compact /> : null}

        <fieldset disabled={!canUpdate || save.isPending} className="flex min-w-0 flex-col gap-6">
          <Section
            icon={ShapesIcon}
            title={t.tab.classification}
            hint={t.tab.classificationHint}
            action={
              canUpdate ? (
                <BrandButton
                  variant="outline"
                  size="xs"
                  disabled={isDirty}
                  title={isDirty ? t.review.saveFirst : undefined}
                  onClick={() => setFilling(true)}
                  leftIcon={<CopyIcon className="size-3.5" aria-hidden="true" />}
                >
                  {t.tab.applyTemplate}
                </BrandButton>
              ) : null
            }
          >
            {field("careClass")}
          </Section>

          <Section icon={DropletIcon} title={t.sections.suitability} hint={t.sections.suitabilityHint}>
            {field("skinTypeIds")}
            {field("sensitiveSkin")}
            {field("generalCare")}
            {field("skinConcernIds")}
            {field("beautyGoalIds")}
          </Section>

          <Section
            icon={FlaskConicalIcon}
            title={t.sections.ingredients}
            hint={t.sections.ingredientsHint}
            action={
              <StatusBadge variant={data.ingredientsReview === "REVIEWED_APPROVED" ? "active" : data.ingredientsReview === "NOT_PROVIDED" ? "draft" : "pending"}>
                {t.ingredients.review[data.ingredientsReview]}
              </StatusBadge>
            }
          >
            {product.legacyIngredients || product.legacyHowToUse ? (
              <details className="rounded-lg border border-border bg-muted/20 p-3 text-xs">
                <summary className="cursor-pointer font-semibold text-foreground">{t.tab.legacyTitle}</summary>
                <p className="mt-1 text-[11px] text-muted-foreground">{t.tab.legacyHint}</p>
                {([[t.tab.legacyIngredients, product.legacyIngredients], [t.tab.legacyHowToUse, product.legacyHowToUse]] as const).map(([title, text]) =>
                  text ? (
                    <div key={title} className="mt-2">
                      <p className="font-medium text-foreground">{title}</p>
                      <p dir="auto" className="whitespace-pre-line break-words text-muted-foreground">{text}</p>
                    </div>
                  ) : null
                )}
              </details>
            ) : null}
            <div className={pair}>
              {field("ingredientsDeclaration")}
              {field("ingredientsSource")}
            </div>
            {field("ingredients")}
            {field("allergenDeclaration")}
            {field("allergens")}
          </Section>

          <Section icon={CalendarClockIcon} title={t.sections.routine} hint={t.sections.routineHint}>
            {field("routineStepId")}
            <div className={pair}>
              {field("useMorning")}
              {field("useEvening")}
              {field("usageFrequency")}
              {draft.state.usageFrequency === "WEEKLY_LIMIT" ? field("maxUsesPerWeek") : null}
            </div>
            <div className={pair}>
              {field("instructionsEn")}
              {field("instructionsAr")}
              {field("applicationNotesEn")}
              {field("applicationNotesAr")}
            </div>
          </Section>

          <Section icon={AlertTriangleIcon} title={t.sections.warnings} hint={t.sections.warningsHint} tone="amber">
            {field("restrictionStatus")}
            <div className={pair}>
              {field("warningsEn")}
              {field("warningsAr")}
            </div>
          </Section>

          <Section icon={SplitIcon} title={t.sections.compatibility} hint={t.sections.compatibilityHint}>
            {data.eligibility.routine.blockedSkinTypeIds.length > 0 ? (
              <FormAlert tone="warning">
                {t.compatibility.blockedSkinTypes}:{" "}
                {data.eligibility.routine.blockedSkinTypeIds
                  .map((id) => nameOf(data.applicableRules.find((rule) => rule.skinType?.id === id)?.skinType))
                  .join(locale === "ar" ? "، " : ", ")}
              </FormAlert>
            ) : null}
            {data.applicableRules.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">{t.compatibility.noRules}</p>
            ) : (
              <ul aria-label={t.sections.compatibility} className="divide-y divide-border/60 rounded-lg border border-border">
                {data.applicableRules.map((rule) => (
                  <li key={rule.id} className="flex flex-col gap-1 px-3 py-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <OutcomeBadge outcome={rule.effect} prefix={t.scope[rule.scope]} />
                      <span className="font-medium text-foreground">
                        {rule.skinType
                          ? t.compatibility.ruleSkinType(nameOf(rule.left), nameOf(rule.skinType))
                          : t.compatibility.rule(nameOf(rule.left), nameOf(rule.right))}
                      </span>
                    </div>
                    <p dir="auto" className="text-[11px] text-muted-foreground">{locale === "ar" ? (rule.reasonAr ?? rule.reasonEn) : rule.reasonEn}</p>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section icon={LinkIcon} title={t.sections.similar} hint={t.sections.similarHint}>
            <RelationsEditor
              label={t.sections.similar}
              value={draft.similar}
              excluded={linked}
              onChange={(similar) => setDraft((current) => ({ ...current, similar }))}
            />
          </Section>
          <Section icon={PlusCircleIcon} title={t.sections.complementary} hint={t.sections.complementaryHint}>
            <RelationsEditor
              label={t.sections.complementary}
              value={draft.complementary}
              excluded={linked}
              onChange={(complementary) => setDraft((current) => ({ ...current, complementary }))}
            />
          </Section>

          <Section icon={SlidersHorizontalIcon} title={t.sections.recommendation} hint={t.sections.recommendationHint}>
            {field("recommendationEnabled")}
            {field("routineEnabled")}
            {field("adminPriority")}
          </Section>
        </fieldset>

        {canUpdate && (isDirty || stale || save.error) ? (
          <div className="sticky bottom-4 z-20 flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-lg">
            {stale ? (
              <FormAlert>
                <span className="flex flex-wrap items-center justify-between gap-2">
                  {t.errors.stale}
                  <BrandButton variant="outline" size="xs" onClick={() => void reloadLatest()}>
                    {t.errors.reload}
                  </BrandButton>
                </span>
              </FormAlert>
            ) : save.error ? (
              <FormAlert>{errorText(save.error, t, locale)}</FormAlert>
            ) : showErrors && Object.keys(localErrors).length > 0 ? (
              <FormAlert>
                {t.errors.fix}: {(Object.keys(localErrors) as IntelligenceField[]).map((name) => t.fields[name]).join(locale === "ar" ? "، " : ", ")}
              </FormAlert>
            ) : null}
            {withdraws ? (
              <FormAlert tone="warning">{base.review.status === "APPROVED" ? t.tab.withdraws : t.tab.withdrawsPending}</FormAlert>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-foreground">{isDirty ? t.tab.unsaved : null}</span>
              <span className="flex gap-2">
                <BrandButton
                  variant="outline"
                  size="sm"
                  disabled={save.isPending || !isDirty}
                  onClick={() => {
                    save.reset();
                    adopt(data);
                  }}
                >
                  {t.common.discard}
                </BrandButton>
                <BrandButton type="submit" size="sm" isLoading={save.isPending} disabled={!isDirty || stale}>
                  {t.common.save}
                </BrandButton>
              </span>
            </div>
          </div>
        ) : null}
      </form>

      <aside className="flex min-w-0 flex-col gap-6">
        <ReviewPanel
          data={data}
          isDirty={isDirty}
          readOnly={readOnly}
          onSaved={(saved) => {
            adopt(saved);
            adoptInCache(saved);
          }}
        />
        <CompletenessPanel data={data} />
      </aside>

      {filling ? <BulkEditDialog products={[{ id: product.id, name: product.name }]} single onClose={() => setFilling(false)} /> : null}
    </div>
  );
}

function Section({
  icon,
  title,
  hint,
  tone,
  action,
  children,
}: {
  icon: LucideIcon;
  title: string;
  hint: string;
  tone?: "brand" | "violet" | "amber";
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <SurfaceCard role="region" aria-label={title}>
      <CardHeading icon={icon} title={title} tone={tone} action={action} />
      <p className="mt-2 text-[11px] text-muted-foreground">{hint}</p>
      <div className="mt-4 flex flex-col gap-4">{children}</div>
    </SurfaceCard>
  );
}

"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CalendarClockIcon, EyeIcon, ImageIcon, ListChecksIcon, MousePointerClickIcon, PlusIcon, Trash2Icon, TypeIcon } from "lucide-react";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { FormField, ToggleSwitch, describedBy, fieldClass } from "@/components/shared/form-fields";
import { ImageUploadField } from "@/components/shared/image-upload-field";
import { applyApiFieldErrors } from "@/lib/form-errors";
import { cn } from "@/lib/utils";
import type { BannerItem } from "@/types/admin";
import { useCreateBanner, useUpdateBanner } from "../hooks/use-banner-mutations";
import { BANNER_ICON_OPTIONS, bannerIcon } from "../lib/banner-icons";
import { MAX_BANNER_HIGHLIGHTS, bannerFormSchema } from "../schemas/banner.schema";
import type { BannerFormValues } from "../types/banner.types";
import { bannerToFormValues, emptyBannerForm } from "../utils/banner-form";
import { BannerPreview } from "./banner-preview";

const FORM_ID = "banner-form";
const FIELDS = Object.keys(emptyBannerForm());
const LINK_HINT = "A page on the site such as /brands or /#offers, or a full https:// link.";

export function BannerForm({ banner }: { banner?: BannerItem }) {
  const router = useRouter();
  const isEdit = Boolean(banner);

  const {
    control,
    register,
    handleSubmit,
    setValue,
    setError,
    formState: { errors, isDirty },
  } = useForm<BannerFormValues>({
    resolver: zodResolver(bannerFormSchema),
    defaultValues: banner ? bannerToFormValues(banner) : emptyBannerForm(),
    mode: "onTouched",
  });
  const highlights = useFieldArray({ control, name: "highlights" });

  const createMutation = useCreateBanner();
  const updateMutation = useUpdateBanner();
  const isSubmitting = createMutation.isPending || updateMutation.isPending;
  const [uploading, setUploading] = React.useState(false);

  const values = useWatch({ control });
  const isActive = values.isActive ?? true;

  function onSubmit(formValues: BannerFormValues) {
    const onSuccess = () => router.push("/banners");
    const onError = (error: unknown) => applyApiFieldErrors(error, setError, FIELDS);
    if (banner) {
      updateMutation.mutate({ id: banner.id, values: formValues }, { onSuccess, onError });
    } else {
      createMutation.mutate(formValues, { onSuccess, onError });
    }
  }

  const textInput = (name: "subheading" | "ctaLabel" | "ctaUrl" | "secondaryCtaLabel" | "secondaryCtaUrl", id: string, maxLength: number, placeholder: string, hint?: string) => (
    <input
      {...register(name)}
      {...describedBy(id, errors[name]?.message, hint)}
      maxLength={maxLength}
      placeholder={placeholder}
      className={fieldClass}
    />
  );

  return (
    <form id={FORM_ID} noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-6">
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex min-w-0 flex-col gap-6">
          <SurfaceCard>
            <CardHeading icon={TypeIcon} title="Slide text" description="Every field is optional — fill in only what this slide needs." />
            <div className="mt-4 grid gap-4">
              <FormField id="banner-subheading" label="Subheading" error={errors.subheading?.message} hint="Small line above the heading.">
                {textInput("subheading", "banner-subheading", 120, "e.g. Beauty powered by AI", "hint")}
              </FormField>

              <FormField
                id="banner-heading"
                label="Heading"
                error={errors.heading?.message}
                hint="Press Enter to start a new line — the last line is shown in the brand color."
              >
                <textarea
                  {...register("heading")}
                  {...describedBy("banner-heading", errors.heading?.message, "hint")}
                  rows={2}
                  maxLength={200}
                  placeholder={"Your Personal\nAI Beauty Assistant"}
                  className={cn(fieldClass, "text-sm font-semibold")}
                />
              </FormField>

              <FormField id="banner-description" label="Description" error={errors.description?.message} hint="Up to three lines are shown on the site.">
                <textarea
                  {...register("description")}
                  {...describedBy("banner-description", errors.description?.message, "hint")}
                  rows={3}
                  maxLength={600}
                  placeholder="Get to know your skin. Discover the right products…"
                  className={fieldClass}
                />
              </FormField>
            </div>
          </SurfaceCard>

          <SurfaceCard>
            <CardHeading icon={ImageIcon} title="Image" description="Shown beside the text, resting on the bottom of the slide." tone="violet" />
            <div className="mt-4">
              <ImageUploadField
                id="banner-image"
                label="Slide image"
                hint="Transparent PNG cut-outs (a model or products) look the most premium. Portrait or square works best."
                error={errors.imageUrl?.message}
                value={values.imageUrl ?? ""}
                onChange={(url) => setValue("imageUrl", url, { shouldDirty: true, shouldValidate: true })}
                onBusyChange={setUploading}
                previewClassName="h-28 w-24 bg-white dark:bg-card"
                fit="contain"
              />
            </div>
          </SurfaceCard>

          <SurfaceCard>
            <CardHeading
              icon={ListChecksIcon}
              title="Highlights"
              description={`Short points listed beside the slide on large screens · up to ${MAX_BANNER_HIGHLIGHTS}`}
              tone="amber"
              action={
                <BrandButton
                  variant="brandOutline"
                  size="sm"
                  onClick={() => highlights.append({ title: "", text: "", icon: "sparkles" })}
                  disabled={highlights.fields.length >= MAX_BANNER_HIGHLIGHTS}
                  leftIcon={<PlusIcon className="size-3.5" />}
                >
                  Add highlight
                </BrandButton>
              }
            />
            <div className="mt-4 flex flex-col gap-3">
              {highlights.fields.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border px-4 py-5 text-center text-xs text-muted-foreground">
                  No highlights. Add points like &quot;AI Skin Analysis — Personalized picks&quot;.
                </p>
              ) : (
                highlights.fields.map((field, index) => {
                  const Icon = bannerIcon(values.highlights?.[index]?.icon);
                  const rowErrors = errors.highlights?.[index];
                  return (
                    <div key={field.id} className="grid gap-3 rounded-lg border border-border/70 bg-muted/20 p-3 sm:grid-cols-[150px_minmax(0,1fr)_minmax(0,1.3fr)_auto] sm:items-start">
                      <FormField id={`banner-highlight-icon-${index}`} label="Icon">
                        <div className="relative">
                          <Icon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-primary" aria-hidden="true" />
                          <select
                            id={`banner-highlight-icon-${index}`}
                            {...register(`highlights.${index}.icon`)}
                            className={cn(fieldClass, "ps-8")}
                          >
                            {BANNER_ICON_OPTIONS.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </FormField>
                      <FormField id={`banner-highlight-title-${index}`} label="Title" required error={rowErrors?.title?.message}>
                        <input
                          {...register(`highlights.${index}.title`)}
                          {...describedBy(`banner-highlight-title-${index}`, rowErrors?.title?.message)}
                          maxLength={60}
                          placeholder="AI Skin Analysis"
                          className={fieldClass}
                        />
                      </FormField>
                      <FormField id={`banner-highlight-text-${index}`} label="Text" error={rowErrors?.text?.message}>
                        <input
                          {...register(`highlights.${index}.text`)}
                          {...describedBy(`banner-highlight-text-${index}`, rowErrors?.text?.message)}
                          maxLength={120}
                          placeholder="Get personalized recommendations"
                          className={fieldClass}
                        />
                      </FormField>
                      <BrandButton
                        variant="dangerOutline"
                        size="iconSm"
                        className="sm:mt-5"
                        onClick={() => highlights.remove(index)}
                        title={`Remove highlight ${index + 1}`}
                      >
                        <Trash2Icon className="size-3.5" aria-hidden="true" />
                      </BrandButton>
                    </div>
                  );
                })
              )}
            </div>
          </SurfaceCard>

          <SurfaceCard>
            <CardHeading icon={MousePointerClickIcon} title="Buttons" description="Optional calls to action. Each button needs a label and a link." />
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <FormField id="banner-cta-label" label="Main button label" error={errors.ctaLabel?.message}>
                {textInput("ctaLabel", "banner-cta-label", 60, "e.g. Start Your Beauty Journey")}
              </FormField>
              <FormField id="banner-cta-url" label="Main button link" error={errors.ctaUrl?.message} hint={LINK_HINT}>
                {textInput("ctaUrl", "banner-cta-url", 500, "/account/skin-analysis", "hint")}
              </FormField>
              <FormField id="banner-cta2-label" label="Second button label" error={errors.secondaryCtaLabel?.message}>
                {textInput("secondaryCtaLabel", "banner-cta2-label", 60, "e.g. Take a Skin Quiz")}
              </FormField>
              <FormField id="banner-cta2-url" label="Second button link" error={errors.secondaryCtaUrl?.message} hint={LINK_HINT}>
                {textInput("secondaryCtaUrl", "banner-cta2-url", 500, "/account/skin-profile", "hint")}
              </FormField>
            </div>
          </SurfaceCard>
        </div>

        <div className="flex min-w-0 flex-col gap-6 xl:sticky xl:top-20 xl:self-start">
          <SurfaceCard>
            <CardHeading icon={EyeIcon} title="Live preview" description="How the slide looks on a large screen." tone="violet" />
            <BannerPreview
              className="mt-4"
              data={{
                subheading: values.subheading ?? "",
                heading: values.heading ?? "",
                description: values.description ?? "",
                imageUrl: values.imageUrl ?? "",
                highlights: (values.highlights ?? []).map((item) => ({ title: item?.title ?? "", text: item?.text ?? "", icon: item?.icon ?? "" })),
                ctaLabel: values.ctaLabel ?? "",
                secondaryCtaLabel: values.secondaryCtaLabel ?? "",
              }}
            />
          </SurfaceCard>

          <SurfaceCard>
            <CardHeading icon={CalendarClockIcon} title="Visibility" description="Show, hide or schedule this slide." />
            <div className="mt-4 flex flex-col gap-4">
              <ToggleSwitch
                id="banner-active"
                checked={isActive}
                onChange={(checked) => setValue("isActive", checked, { shouldDirty: true })}
                label={isActive ? "Visible on the home page" : "Hidden"}
                description="Hidden banners stay saved here but are not shown to customers."
              />
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
                <FormField id="banner-starts" label="Show from" error={errors.startsAt?.message} hint="Empty: right away.">
                  <input
                    {...register("startsAt")}
                    {...describedBy("banner-starts", errors.startsAt?.message, "hint")}
                    type="datetime-local"
                    className={fieldClass}
                  />
                </FormField>
                <FormField id="banner-ends" label="Show until" error={errors.endsAt?.message} hint="Empty: no end date.">
                  <input
                    {...register("endsAt")}
                    {...describedBy("banner-ends", errors.endsAt?.message, "hint")}
                    type="datetime-local"
                    className={fieldClass}
                  />
                </FormField>
              </div>
            </div>
          </SurfaceCard>
        </div>
      </div>

      <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/95 px-4 py-3 shadow-lg backdrop-blur-md">
        <p className="text-[11px] text-muted-foreground">
          {uploading
            ? "Wait for the image to finish uploading."
            : Object.keys(errors).length > 0
              ? "Fix the highlighted fields to continue."
              : isEdit && !isDirty
                ? "No unsaved changes."
                : "Saved banners appear on the home page within a minute."}
        </p>
        <div className="flex items-center gap-2">
          <Link href="/banners" className={buttonVariants({ variant: "outline", size: "sm" })}>
            Cancel
          </Link>
          <BrandButton
            type="submit"
            form={FORM_ID}
            variant="primary"
            size="sm"
            isLoading={isSubmitting}
            disabled={uploading || (isEdit && !isDirty)}
          >
            {isEdit ? "Save changes" : "Create banner"}
          </BrandButton>
        </div>
      </div>
    </form>
  );
}

"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CrownIcon, EyeIcon, EyeOffIcon, KeyRoundIcon, ShieldCheckIcon, ShieldIcon, UserRoundIcon } from "lucide-react";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { FormField, describedBy, fieldClass } from "@/components/shared/form-fields";
import { ApiErrorState } from "@/components/ui/errors";
import { SkeletonCard } from "@/components/ui/loading";
import { usePermissionCatalog } from "@/features/permissions/hooks/use-permissions";
import { catalogCodes, sortModules } from "@/features/permissions/utils/permission-catalog";
import { applyApiFieldErrors } from "@/lib/form-errors";
import { cn } from "@/lib/utils";
import { isApiError } from "@/types/api-error";
import { useCreateAdmin } from "../hooks/use-create-admin";
import {
  ADMIN_EMAIL_MAX,
  ADMIN_NAME_MAX,
  ADMIN_PASSWORD_MAX,
  ADMIN_PHONE_MAX,
  EMPTY_ADMIN_FORM,
  createAdminFormSchema,
  type CreateAdminFormValues,
} from "../schemas/admin.schema";
import { AdminPermissionGrid } from "./admin-permission-grid";

const FORM_ID = "admin-form";
const SERVER_FIELDS = ["fullName", "email", "phone", "password", "role", "permissions"] as const;
const CONFLICT_MESSAGE = "An account with this email or phone already exists";

const ROLE_OPTIONS = [
  {
    value: "ADMIN",
    title: "Admin",
    description: "Only the permissions you choose below.",
    icon: ShieldIcon,
  },
  {
    value: "SUPER_ADMIN",
    title: "Super admin",
    description: "Every permission, including managing other admins.",
    icon: CrownIcon,
  },
] as const;

export function AdminForm() {
  const router = useRouter();
  const [showPassword, setShowPassword] = React.useState(false);
  const catalogQuery = usePermissionCatalog();
  const catalog = React.useMemo(() => sortModules(catalogQuery.data ?? []), [catalogQuery.data]);
  const totalPermissions = React.useMemo(() => catalogCodes(catalog).size, [catalog]);

  const {
    control,
    register,
    handleSubmit,
    setError,
    setFocus,
    formState: { errors },
  } = useForm<CreateAdminFormValues>({
    resolver: zodResolver(createAdminFormSchema),
    defaultValues: EMPTY_ADMIN_FORM,
    mode: "onTouched",
  });

  const createMutation = useCreateAdmin();
  const [role, permissions] = useWatch({ control, name: ["role", "permissions"] });
  const isSuperAdmin = role === "SUPER_ADMIN";

  function handleServerError(error: unknown) {
    if (applyApiFieldErrors(error, setError, SERVER_FIELDS)) return;
    if (isApiError(error) && error.status === 409) {
      setError("email", { type: "server", message: CONFLICT_MESSAGE });
      setError("phone", { type: "server", message: CONFLICT_MESSAGE });
      setFocus("email");
      return;
    }
    setError("root", {
      type: "server",
      message:
        isApiError(error) && error.status === 403
          ? "Only a super admin can add admins."
          : isApiError(error) && error.status !== 0
            ? error.message
            : "The admin couldn't be created. Check your connection and try again.",
    });
  }

  function onSubmit(values: CreateAdminFormValues) {
    createMutation.mutate(
      {
        fullName: values.fullName,
        email: values.email,
        phone: values.phone,
        password: values.password,
        role: values.role,
        permissions: values.role === "SUPER_ADMIN" ? [] : values.permissions,
      },
      { onSuccess: () => router.push("/users?tab=admins"), onError: handleServerError }
    );
  }

  const submitting = createMutation.isPending;
  const permissionsError = errors.permissions?.message;

  return (
    <form id={FORM_ID} noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-6">
      <div className="grid gap-6 xl:grid-cols-2">
        <SurfaceCard>
          <CardHeading icon={UserRoundIcon} title="Account" description="They sign in to the dashboard with this email." />
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <FormField id="admin-name" label="Full name" required error={errors.fullName?.message} className="sm:col-span-2">
              <input
                {...register("fullName")}
                {...describedBy("admin-name", errors.fullName?.message)}
                maxLength={ADMIN_NAME_MAX}
                autoComplete="off"
                placeholder="e.g. Sara Ahmed"
                className={fieldClass}
              />
            </FormField>
            <FormField id="admin-email" label="Email" required error={errors.email?.message}>
              <input
                {...register("email")}
                {...describedBy("admin-email", errors.email?.message)}
                type="email"
                maxLength={ADMIN_EMAIL_MAX}
                autoComplete="off"
                placeholder="name@example.com"
                className={fieldClass}
              />
            </FormField>
            <FormField id="admin-phone" label="Phone" required error={errors.phone?.message} hint="With country code, e.g. +201012345678.">
              <input
                {...register("phone")}
                {...describedBy("admin-phone", errors.phone?.message, "hint")}
                type="tel"
                inputMode="tel"
                maxLength={ADMIN_PHONE_MAX}
                autoComplete="off"
                placeholder="+201012345678"
                className={fieldClass}
              />
            </FormField>
          </div>
        </SurfaceCard>

        <SurfaceCard>
          <CardHeading
            icon={KeyRoundIcon}
            title="Password"
            description="Share it with them securely; they can change it after signing in."
            tone="violet"
          />
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <FormField id="admin-password" label="Password" required error={errors.password?.message} hint="At least 8 characters.">
              <div className="relative">
                <input
                  {...register("password")}
                  {...describedBy("admin-password", errors.password?.message, "hint")}
                  type={showPassword ? "text" : "password"}
                  maxLength={ADMIN_PASSWORD_MAX}
                  autoComplete="new-password"
                  className={cn(fieldClass, "pe-9")}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  className="absolute inset-y-0 end-0 flex w-9 items-center justify-center rounded-e-lg text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {showPassword ? <EyeOffIcon className="size-3.5" /> : <EyeIcon className="size-3.5" />}
                </button>
              </div>
            </FormField>
            <FormField id="admin-confirm" label="Confirm password" required error={errors.confirmPassword?.message}>
              <input
                {...register("confirmPassword")}
                {...describedBy("admin-confirm", errors.confirmPassword?.message)}
                type={showPassword ? "text" : "password"}
                maxLength={ADMIN_PASSWORD_MAX}
                autoComplete="new-password"
                className={fieldClass}
              />
            </FormField>
          </div>
        </SurfaceCard>
      </div>

      <SurfaceCard>
        <CardHeading icon={ShieldCheckIcon} title="Role" description="What this account can do in the dashboard." />
        <Controller
          control={control}
          name="role"
          render={({ field }) => (
            <div role="radiogroup" aria-label="Role" className="mt-4 grid gap-3 sm:grid-cols-2">
              {ROLE_OPTIONS.map((option) => {
                const active = field.value === option.value;
                const Icon = option.icon;
                return (
                  <label
                    key={option.value}
                    className={cn(
                      "flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring",
                      active ? "border-primary bg-primary/5" : "border-border hover:border-primary/40"
                    )}
                  >
                    <input
                      type="radio"
                      name={field.name}
                      value={option.value}
                      checked={active}
                      onChange={() => field.onChange(option.value)}
                      onBlur={field.onBlur}
                      className="sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className={cn(
                        "flex size-9 shrink-0 items-center justify-center rounded-lg",
                        active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                      )}
                    >
                      <Icon className="size-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-foreground">{option.title}</span>
                      <span className="block text-[11px] text-muted-foreground">{option.description}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        />
      </SurfaceCard>

      <SurfaceCard>
        <CardHeading
          icon={KeyRoundIcon}
          title="Permissions"
          tone="violet"
          description={
            isSuperAdmin
              ? "Super admins get every permission automatically."
              : `${permissions.length} of ${totalPermissions} selected`
          }
          action={
            !isSuperAdmin && totalPermissions > 0 ? (
              <Controller
                control={control}
                name="permissions"
                render={({ field }) => (
                  <div className="flex items-center gap-2">
                    <BrandButton
                      variant="outline"
                      size="xs"
                      disabled={submitting || field.value.length === totalPermissions}
                      onClick={() => field.onChange([...catalogCodes(catalog)])}
                    >
                      Select all
                    </BrandButton>
                    <BrandButton
                      variant="ghost"
                      size="xs"
                      disabled={submitting || field.value.length === 0}
                      onClick={() => field.onChange([])}
                    >
                      Clear
                    </BrandButton>
                  </div>
                )}
              />
            ) : undefined
          }
        />
        <div className="mt-4">
          {catalogQuery.isPending ? (
            <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3" aria-busy="true">
              {Array.from({ length: 6 }, (_, i) => (
                <SkeletonCard key={i} className="h-40" />
              ))}
            </div>
          ) : catalogQuery.error ? (
            <ApiErrorState
              error={catalogQuery.error}
              resource="permissions"
              onRetry={() => catalogQuery.refetch()}
              isRetrying={catalogQuery.isFetching}
            />
          ) : (
            <Controller
              control={control}
              name="permissions"
              render={({ field }) => (
                <AdminPermissionGrid
                  catalog={catalog}
                  selected={new Set(field.value)}
                  locked={isSuperAdmin}
                  disabled={submitting}
                  onChange={(next) => field.onChange([...next])}
                />
              )}
            />
          )}
          {permissionsError && !isSuperAdmin ? (
            <p id="admin-permissions-error" role="alert" className="mt-3 text-[11px] font-medium text-destructive">
              {permissionsError}
            </p>
          ) : null}
        </div>
      </SurfaceCard>

      {errors.root?.message ? (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-xs font-medium text-destructive">
          {errors.root.message}
        </p>
      ) : null}

      <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/95 px-4 py-3 shadow-lg backdrop-blur-md">
        <p className="text-[11px] text-muted-foreground">
          {Object.keys(errors).length > 0 ? "Fix the highlighted fields to continue." : "Fields marked * are required."}
        </p>
        <div className="flex items-center gap-2">
          <Link href="/users?tab=admins" className={buttonVariants({ variant: "outline", size: "sm" })}>
            Cancel
          </Link>
          <BrandButton type="submit" form={FORM_ID} variant="primary" size="sm" isLoading={submitting}>
            {isSuperAdmin ? "Create super admin" : "Create admin"}
          </BrandButton>
        </div>
      </div>
    </form>
  );
}

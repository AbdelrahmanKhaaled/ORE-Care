"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeftIcon, BoxesIcon, DatabaseIcon, FileTextIcon, ImageIcon, RotateCwIcon, TagIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { Can, useCan } from "@/components/shared/can";
import { PermissionLink } from "@/components/shared/permission-link";
import { ApiErrorState } from "@/components/ui/errors";
import { SkeletonCard } from "@/components/ui/loading";
import { BrandButton, buttonVariants } from "@/design-system/components/buttons";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { StatusBadge } from "@/design-system/components/badges";
import { ErpSyncIndicator } from "@/features/erp/components/erp-sync-indicator";
import { ManagedByInbucoNotice } from "@/features/erp/components/managed-by-inbuco";
import { ProductIntelligenceTab } from "@/features/product-intelligence/components/product-intelligence-tab";
import { useIntelligenceLanguage } from "@/features/product-intelligence/language";
import { cn } from "@/lib/utils";
import { formatDateTime, formatMoney } from "@/lib/format";
import type { ProductDetail } from "@/types/admin";
import { useProductDetail } from "../hooks/use-products";
import { AvailabilityBadge, ProductPrice, ProductStatusBadge } from "./product-badges";
import { ProductEnrichmentForm } from "./product-enrichment-form";
import { ProductThumbnail } from "./product-thumbnail";
import { BranchStockTable } from "./branch-stock-table";

function BackLink() {
  return (
    <Link href="/products" className={buttonVariants({ variant: "outline", size: "sm" })}>
      <ArrowLeftIcon className="size-3.5" aria-hidden="true" />
      Back to products
    </Link>
  );
}

export function ProductDetailView({ id }: { id: string }) {
  const { data: product, isPending, error, refetch, isFetching } = useProductDetail(id);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Catalog · Products"
        title={product ? product.name : "Product"}
        description="Product data from INBUCO with the local details shown on the storefront."
        actions={
          <>
            <ErpSyncIndicator />
            <BrandButton
              variant="outline"
              size="sm"
              onClick={() => refetch()}
              isLoading={isFetching && !isPending}
              leftIcon={<RotateCwIcon className="size-3.5" />}
            >
              Refresh
            </BrandButton>
            <BackLink />
          </>
        }
      />
      {isPending ? (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]" aria-busy="true" aria-label="Loading product">
          <div className="flex flex-col gap-6">
            <SkeletonCard className="h-72" />
            <SkeletonCard className="h-64" />
          </div>
          <SkeletonCard className="h-96" />
        </div>
      ) : error ? (
        <ApiErrorState error={error} resource="product" onRetry={() => refetch()} isRetrying={isFetching} />
      ) : (
        <ProductTabs product={product} />
      )}
    </div>
  );
}

const TABS = ["catalogue", "intelligence"] as const;

/** Both panels stay mounted once opened, so switching tabs never loses unsaved changes. */
function ProductTabs({ product }: { product: ProductDetail }) {
  const { t, locale } = useIntelligenceLanguage();
  /** `?tab=intelligence`: from a list of products that need something there. */
  const linked = useSearchParams()?.get("tab") === "intelligence";
  const [active, setActive] = React.useState<(typeof TABS)[number]>(linked ? "intelligence" : "catalogue");
  const [opened, setOpened] = React.useState(linked);

  function select(tab: (typeof TABS)[number]) {
    setActive(tab);
    if (tab === "intelligence") setOpened(true);
  }

  return (
    <div className="flex flex-col gap-6">
      <div role="tablist" aria-label={t.tabs.label} lang={locale} className="flex gap-1 border-b border-border">
        {TABS.map((tab, index) => (
          <button
            key={tab}
            id={`product-tab-${tab}`}
            type="button"
            role="tab"
            aria-selected={active === tab}
            aria-controls={`product-panel-${tab}`}
            tabIndex={active === tab ? 0 : -1}
            onClick={() => select(tab)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
              const next = TABS[(index + 1) % TABS.length];
              select(next);
              document.getElementById(`product-tab-${next}`)?.focus();
            }}
            className={cn(
              "-mb-px border-b-2 px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              active === tab ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {t.tabs[tab]}
          </button>
        ))}
      </div>
      <div id="product-panel-catalogue" role="tabpanel" aria-labelledby="product-tab-catalogue" hidden={active !== "catalogue"}>
        <ProductDetailBody product={product} />
      </div>
      <div id="product-panel-intelligence" role="tabpanel" aria-labelledby="product-tab-intelligence" hidden={active !== "intelligence"}>
        {opened ? <ProductIntelligenceTab productId={product.id} isDeleted={Boolean(product.deletedAt)} /> : null}
      </div>
    </div>
  );
}

function Fact({ label, children, mono }: { label: string; children: ReactNode; mono?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-xl border border-border/70 bg-muted/20 p-3">
      <dt className="text-[11px] text-muted-foreground">{label}</dt>
      <dd className={mono ? "break-all font-mono text-xs font-semibold text-foreground" : "break-words text-xs font-semibold text-foreground"}>
        {children}
      </dd>
    </div>
  );
}

function ProductDetailBody({ product }: { product: ProductDetail }) {
  const canEdit = useCan("products.update");
  const isDeleted = Boolean(product.deletedAt);
  const images = [...product.images].sort((a, b) => a.sortOrder - b.sortOrder);
  const { availability } = product;
  const size = product.sizeValue !== null ? `${product.sizeValue} ${product.sizeUnit?.toLowerCase() ?? ""}`.trim() : "—";

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
      <div className="flex min-w-0 flex-col gap-6">
        <ManagedByInbucoNotice>
          Name, SKU, barcode, prices, brand, categories, images, status and stock are synchronised from INBUCO and are
          read-only. {canEdit && !isDeleted ? "Edit the local details in the form beside them." : null}
        </ManagedByInbucoNotice>

        <SurfaceCard>
          <CardHeading icon={DatabaseIcon} title="ERP data" description="Identity, pricing and classification from INBUCO." />
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <ProductStatusBadge status={product.status} isDeleted={isDeleted} />
            <AvailabilityBadge availability={availability} />
            {product.onSale ? <StatusBadge variant="pending">On sale</StatusBadge> : null}
            {product.isFeatured ? <StatusBadge variant="superAdmin">Featured</StatusBadge> : null}
            <span className="ms-auto text-sm">
              <ProductPrice product={product} />
            </span>
          </div>
          <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Fact label="ERP id" mono>{product.erpExternalId}</Fact>
            <Fact label="SKU" mono>{product.sku ?? "—"}</Fact>
            <Fact label="Barcode" mono>{product.barcode ?? "—"}</Fact>
            <Fact label="Name (English)">{product.nameEn ?? "—"}</Fact>
            <Fact label="Name (Arabic)">
              <span dir="rtl">{product.nameAr ?? "—"}</span>
            </Fact>
            <Fact label="Brand">{product.brand?.name ?? "No brand"}</Fact>
            <Fact label="Categories">{product.categories.map((c) => c.name).join(", ") || "—"}</Fact>
            <Fact label="Size">{size}</Fact>
            <Fact label="Slug" mono>{product.slug}</Fact>
            <Fact label="Regular price">{formatMoney(product.regularPrice, product.currency)}</Fact>
            <Fact label="Sale price">{formatMoney(product.salePrice, product.currency)}</Fact>
            <Fact label="Compare-at price">{formatMoney(product.compareAtPrice, product.currency)}</Fact>
            <Fact label="ERP price">{formatMoney(product.erpPrice, product.currency)}</Fact>
            <Fact label="VAT">
              {product.pricesIncludeVat ? "Prices include VAT" : "Prices exclude VAT"}
              {product.vatRate !== null ? ` · ${product.vatRate}%` : ""}
            </Fact>
            <Fact label="Currency">{product.currency}</Fact>
            <Fact label="ERP updated">{formatDateTime(product.erpUpdatedAt)}</Fact>
            <Fact label="ERP synced">{formatDateTime(product.erpSyncedAt)}</Fact>
            <Fact label="Rating">
              {product.ratingCount > 0 ? `${product.ratingAvg.toFixed(1)} / 5 (${product.ratingCount})` : "No reviews"}
            </Fact>
          </dl>
        </SurfaceCard>

        <SurfaceCard>
          <CardHeading
            icon={BoxesIcon}
            title="Availability"
            tone="violet"
            description="Sellable = ERP available − reserved by local orders."
            action={
              <PermissionLink
                permission="inventory.view"
                href={`/inventory/${product.id}`}
                className="text-[11px] font-medium text-primary underline-offset-2 hover:underline"
                fallback={null}
              >
                Reservation history
              </PermissionLink>
            }
          />
          <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Fact label="ERP available">{availability.erpAvailable.toLocaleString()}</Fact>
            <Fact label="Reserved (local)">{availability.reservedQuantity.toLocaleString()}</Fact>
            <Fact label="Sellable">{availability.sellable.toLocaleString()}</Fact>
            <Fact label="Low stock at">{availability.lowStockThreshold.toLocaleString()}</Fact>
          </dl>
          <BranchStockTable branches={product.branches} />
        </SurfaceCard>

        <SurfaceCard>
          <CardHeading icon={FileTextIcon} title="Descriptions" description="Synchronised from INBUCO." />
          <div className="mt-4 grid gap-4 text-xs md:grid-cols-2">
            <div className="flex flex-col gap-1">
              <h3 className="font-semibold text-foreground">English</h3>
              <p className="whitespace-pre-line text-muted-foreground">{product.descriptionEn || product.description || "—"}</p>
            </div>
            <div className="flex flex-col gap-1">
              <h3 className="font-semibold text-foreground">Arabic</h3>
              <p dir="rtl" className="whitespace-pre-line text-muted-foreground">{product.descriptionAr || "—"}</p>
            </div>
          </div>
        </SurfaceCard>

        <SurfaceCard>
          <CardHeading icon={ImageIcon} title={`Images (${images.length})`} description="Images are managed in INBUCO." />
          {images.length > 0 ? (
            <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
              {images.map((image) => (
                <ProductThumbnail key={image.id} src={image.url} alt={image.altText ?? product.name} className="size-20" />
              ))}
            </div>
          ) : (
            <p className="mt-4 text-xs text-muted-foreground">No images.</p>
          )}
        </SurfaceCard>
      </div>

      <div className="flex min-w-0 flex-col gap-6">
        {isDeleted ? (
          <p className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
            Deleted {formatDateTime(product.deletedAt)}. Deleted products are read-only and hidden from the storefront.
          </p>
        ) : (
          <Can permission="products.update" fallback={<EnrichmentSummary product={product} />}>
            <ProductEnrichmentForm key={product.updatedAt} product={product} />
          </Can>
        )}
      </div>
    </div>
  );
}

/** Read-only view of the local enrichment for admins without products.update. */
function EnrichmentSummary({ product }: { product: ProductDetail }) {
  const groups = [
    { label: "Skin types", items: product.skinTypes },
    { label: "Skin concerns", items: product.skinConcerns },
    { label: "Beauty goals", items: product.beautyGoals },
    { label: "Tags", items: product.tags },
  ];
  return (
    <SurfaceCard>
      <CardHeading icon={TagIcon} title="Local details" description="Storefront content added in ORÈ CARE." />
      <dl className="mt-4 flex flex-col gap-3 text-xs">
        <div>
          <dt className="font-semibold text-foreground">Key ingredient</dt>
          <dd className="text-muted-foreground">{product.keyIngredient || "—"}</dd>
        </div>
        <div>
          <dt className="font-semibold text-foreground">How to use</dt>
          <dd className="whitespace-pre-line text-muted-foreground">{product.howToUse || "—"}</dd>
        </div>
        <div>
          <dt className="font-semibold text-foreground">Ingredients</dt>
          <dd className="whitespace-pre-line text-muted-foreground">{product.ingredients || "—"}</dd>
        </div>
        {groups.map((group) => (
          <div key={group.label}>
            <dt className="font-semibold text-foreground">{group.label}</dt>
            <dd className="text-muted-foreground">{group.items.map((item) => item.name).join(", ") || "—"}</dd>
          </div>
        ))}
      </dl>
    </SurfaceCard>
  );
}

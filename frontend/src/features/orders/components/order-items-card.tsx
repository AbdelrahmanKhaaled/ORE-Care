import { PackageIcon } from "lucide-react";
import { CardHeading, SurfaceCard } from "@/design-system/components/cards";
import { ImagePreview } from "@/components/shared/image-url-field";
import { formatMoney } from "@/lib/format";
import type { OrderDetail } from "@/types/admin";

export function OrderItemsCard({ order }: { order: OrderDetail }) {
  const units = order.items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <SurfaceCard className="flex flex-col gap-4">
      <CardHeading
        icon={PackageIcon}
        title="Items"
        description={`${order.items.length} ${order.items.length === 1 ? "product" : "products"} · ${units} ${units === 1 ? "unit" : "units"}`}
      />

      <div className="-mx-5 overflow-x-auto sm:-mx-6">
        <table className="w-full min-w-[620px] text-left text-xs">
          <thead className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            <tr className="border-b border-border/60">
              <th scope="col" className="px-5 pb-2 sm:px-6">Product</th>
              <th scope="col" className="px-3 pb-2">SKU</th>
              <th scope="col" className="px-3 pb-2 text-center">Qty</th>
              <th scope="col" className="px-3 pb-2 text-right">Price</th>
              <th scope="col" className="px-5 pb-2 text-right sm:px-6">Subtotal</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {order.items.map((item) => (
              <tr key={item.id} className="transition-colors hover:bg-muted/30">
                <td className="px-5 py-3 sm:px-6">
                  <div className="flex items-center gap-3">
                    <ImagePreview src={item.imageUrl} alt={item.productName} className="size-12 rounded-lg" />
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-foreground">{item.productName}</p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {item.brandName}
                        {item.sizeLabel ? ` · ${item.sizeLabel}` : ""}
                      </p>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-3 font-mono text-[11px] text-muted-foreground">{item.sku}</td>
                <td className="px-3 py-3 text-center font-semibold tabular-nums text-foreground">× {item.quantity}</td>
                <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-muted-foreground">
                  {formatMoney(item.unitPrice, order.currency)}
                </td>
                <td className="whitespace-nowrap px-5 py-3 text-right font-bold tabular-nums text-foreground sm:px-6">
                  {formatMoney(item.lineTotal, order.currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <dl className="ms-auto flex w-full max-w-xs flex-col gap-2 border-t border-border/60 pt-4 text-xs">
        <div className="flex justify-between text-muted-foreground">
          <dt>Subtotal</dt>
          <dd className="tabular-nums text-foreground">{formatMoney(order.subtotalAmount, order.currency)}</dd>
        </div>
        {order.discountAmount > 0 || order.coupon ? (
          <div className="flex justify-between text-muted-foreground">
            <dt>{order.coupon ? `Coupon (${order.coupon.code})` : "Discount"}</dt>
            <dd className="tabular-nums text-emerald-700 dark:text-emerald-400">
              {order.discountAmount > 0 ? `− ${formatMoney(order.discountAmount, order.currency)}` : "Free delivery"}
            </dd>
          </div>
        ) : null}
        {order.loyaltyDiscountAmount > 0 ? (
          <div className="flex justify-between text-muted-foreground">
            <dt>Loyalty discount ({order.loyaltyPointsRedeemed.toLocaleString()} points)</dt>
            <dd className="tabular-nums text-emerald-700 dark:text-emerald-400">
              − {formatMoney(order.loyaltyDiscountAmount, order.currency)}
            </dd>
          </div>
        ) : null}
        <div className="flex justify-between text-muted-foreground">
          <dt>Shipping</dt>
          {/* The stored fee charged when the order was placed; it never depends on a carrier quote. */}
          <dd className="tabular-nums text-foreground">{formatMoney(order.deliveryFee, order.currency)}</dd>
        </div>
        {order.codFee && order.codFee > 0 ? (
          <div className="flex justify-between text-muted-foreground">
            <dt>Cash-on-delivery fee</dt>
            <dd className="tabular-nums text-foreground">{formatMoney(order.codFee, order.currency)}</dd>
          </div>
        ) : null}
        <div className="flex justify-between border-t border-dashed border-border pt-2 text-sm font-bold text-foreground">
          <dt>Total</dt>
          <dd className="tabular-nums">{formatMoney(order.totalAmount, order.currency)}</dd>
        </div>
        {order.loyaltyPointsEarned > 0 ? (
          <div className="flex justify-between text-muted-foreground">
            <dt>Loyalty points earned</dt>
            <dd className="tabular-nums font-semibold text-primary">+{order.loyaltyPointsEarned.toLocaleString()}</dd>
          </div>
        ) : null}
      </dl>
    </SurfaceCard>
  );
}

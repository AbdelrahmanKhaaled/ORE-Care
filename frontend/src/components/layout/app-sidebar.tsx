"use client";

import {
  BarChart3Icon,
  BoxesIcon,
  FlaskConicalIcon,
  FolderTreeIcon,
  GalleryHorizontalEndIcon,
  GiftIcon,
  LayoutDashboardIcon,
  LogOutIcon,
  PackageIcon,
  RefreshCwIcon,
  ScrollTextIcon,
  ShoppingBagIcon,
  StarIcon,
  StoreIcon,
  TagsIcon,
  TicketPercentIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { BrandEmblem, BrandWordmark } from "@/components/shared/brand-logo";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { useLogout } from "@/features/auth/hooks/use-logout";
import { usePermissionChecker, usePermissionState } from "@/features/permissions/hooks/use-my-permissions";
import { APP_DIRECTION, NAV_GROUPS, visibleNav, type NavItem } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth.store";

const ICONS: Record<string, LucideIcon> = {
  Dashboard: LayoutDashboardIcon,
  Products: PackageIcon,
  "Skin Intelligence": FlaskConicalIcon,
  Categories: FolderTreeIcon,
  Brands: TagsIcon,
  "Home Banners": GalleryHorizontalEndIcon,
  Orders: ShoppingBagIcon,
  Inventory: BoxesIcon,
  Branches: StoreIcon,
  "ERP Sync": RefreshCwIcon,
  Users: UsersIcon,
  Reviews: StarIcon,
  "Loyalty Points": GiftIcon,
  Coupons: TicketPercentIcon,
  Analytics: BarChart3Icon,
  "Audit Logs": ScrollTextIcon,
};

export function AppSidebar() {
  const pathname = usePathname();
  const user = useAuthStore((state) => state.user);
  const { logout, pending } = useLogout();
  const [confirmLogout, setConfirmLogout] = useState(false);
  const { status: permissionStatus } = usePermissionState();
  const can = usePermissionChecker();
  const navItems = visibleNav(can);

  return (
    <Sidebar collapsible="icon" variant="sidebar" dir={APP_DIRECTION} aria-label="Main navigation">
      <SidebarHeader className="border-b border-sidebar-border/70 py-3">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" tooltip="ORÈ CARE" render={<Link href="/" aria-label="ORÈ CARE dashboard home" />}>
              <BrandEmblem size={32} />
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex items-center gap-2">
                  <BrandWordmark />
                  <span className="rounded-full bg-[#8B5CF6]/15 px-1.5 py-px text-[9px] font-bold tracking-wider text-[#6D28D9] dark:text-[#C4B5FD]">
                    ADMIN
                  </span>
                </div>
                <span className="text-[10px] font-medium tracking-wide text-muted-foreground">Operations Workspace</span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent className="py-2">
        {permissionStatus === "loading" ? (
          <SidebarGroup aria-busy="true" aria-label="Loading navigation">
            <SidebarMenu>
              {Array.from({ length: 6 }, (_, index) => (
                <SidebarMenuItem key={index}>
                  <SidebarMenuSkeleton showIcon />
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroup>
        ) : (
          NAV_GROUPS.map((group) => {
            const items = navItems.filter((item) => item.group === group);
            if (items.length === 0) return null;
            return (
              <SidebarGroup key={group}>
                <SidebarGroupLabel className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/80">
                  {group}
                </SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {items.map((item) => (
                      <NavRow
                        key={item.href}
                        item={item}
                        active={item.href === "/" ? pathname === "/" : pathname.startsWith(item.href)}
                      />
                    ))}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            );
          })
        )}
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border/70">
        <SidebarMenu>
          <SidebarMenuItem>
            <div className="flex items-center gap-2 overflow-hidden rounded-md p-2 group-data-[collapsible=icon]:p-0">
              <Avatar size="sm">
                <AvatarFallback className="bg-primary/10 text-[11px] font-semibold text-primary">
                  {initials(user?.fullName ?? "Admin")}
                </AvatarFallback>
              </Avatar>
              <div className="flex min-w-0 flex-col group-data-[collapsible=icon]:hidden">
                <span className="truncate text-xs font-semibold text-foreground">{user?.fullName ?? "Administrator"}</span>
                <span className="truncate text-[10px] text-muted-foreground">{formatRole(user?.role)}</span>
              </div>
            </div>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Log out"
              onClick={() => setConfirmLogout(true)}
              className="text-muted-foreground hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/40 dark:hover:text-rose-300"
            >
              <LogOutIcon aria-hidden="true" />
              <span>Log out</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />

      <ConfirmDialog
        open={confirmLogout}
        title="Sign out"
        description="You will need your email and password to open the dashboard again."
        confirmLabel="Sign out"
        pending={pending}
        onConfirm={logout}
        onOpenChange={setConfirmLogout}
      />
    </Sidebar>
  );
}

function NavRow({ item, active }: { item: NavItem; active: boolean }) {
  const { isMobile, setOpenMobile } = useSidebar();
  const Icon = ICONS[item.title] ?? LayoutDashboardIcon;

  if (!item.enabled) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton tooltip={`${item.title} (soon)`} disabled>
          <Icon aria-hidden="true" />
          <span>{item.title}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  }

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        tooltip={item.title}
        isActive={active}
        render={
          <Link
            href={item.href}
            aria-current={active ? "page" : undefined}
            onClick={() => {
              if (isMobile) setOpenMobile(false);
            }}
          />
        }
        className={cn(
          "relative h-9 font-medium text-foreground/75 transition-colors",
          active &&
            "bg-primary/10! font-semibold text-primary! before:absolute before:inset-y-1.5 before:left-0 before:w-0.75 before:rounded-full before:bg-primary group-data-[collapsible=icon]:before:hidden"
        )}
      >
        <Icon aria-hidden="true" className={cn(active ? "text-primary" : "text-muted-foreground")} />
        <span>{item.title}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function formatRole(role?: string): string {
  if (role === "SUPER_ADMIN") return "Super Admin";
  if (role === "ADMIN") return "Admin";
  return "Administrator";
}

function initials(name: string): string {
  const letters = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "");
  return letters.join("") || "OC";
}

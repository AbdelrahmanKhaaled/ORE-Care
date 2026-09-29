"use client";

import {
  BarChart3Icon,
  BoxesIcon,
  FolderTreeIcon,
  LayoutDashboardIcon,
  LogOutIcon,
  PackageIcon,
  ShoppingBagIcon,
  SparklesIcon,
  StarIcon,
  TagsIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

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
  SidebarRail,
} from "@/components/ui/sidebar";
import { APP_DIRECTION, MAIN_NAV, type NavItem } from "@/lib/constants";
import { notifyError } from "@/lib/notify";
import { logoutAdmin } from "@/services/auth.service";
import { useAuthStore } from "@/stores/auth.store";

const ICONS: Record<string, LucideIcon> = {
  Dashboard: LayoutDashboardIcon,
  Products: PackageIcon,
  Categories: FolderTreeIcon,
  Brands: TagsIcon,
  Orders: ShoppingBagIcon,
  Inventory: BoxesIcon,
  Users: UsersIcon,
  Reviews: StarIcon,
  Analytics: BarChart3Icon,
};

export function AppSidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const clearSession = useAuthStore((state) => state.clearSession);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [pending, setPending] = useState(false);

  async function handleLogout() {
    setPending(true);
    try {
      await logoutAdmin();
      clearSession();
      router.replace("/login");
    } catch (error) {
      notifyError(error, "Could not sign out");
    } finally {
      setPending(false);
      setConfirmLogout(false);
    }
  }

  return (
    <Sidebar collapsible="icon" variant="sidebar" dir={APP_DIRECTION}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" tooltip="ORÈ CARE" render={<Link href="/" />}>
              <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <SparklesIcon />
              </span>
              <span className="flex flex-col gap-0.5 leading-none">
                <span className="font-semibold tracking-wide">ORÈ CARE</span>
                <span className="text-xs text-muted-foreground">Admin</span>
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Workspace</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {MAIN_NAV.map((item) => (
                <NavRow key={item.href} item={item} active={item.href === "/" ? pathname === "/" : pathname.startsWith(item.href)} />
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip={user?.fullName ?? "Profile"} disabled>
              <Avatar size="sm">
                <AvatarFallback>{initials(user?.fullName ?? "Admin")}</AvatarFallback>
              </Avatar>
              <span className="truncate">{user?.fullName ?? "Profile"}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip="Log out" onClick={() => setConfirmLogout(true)}>
              <LogOutIcon />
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
        onConfirm={handleLogout}
        onOpenChange={setConfirmLogout}
      />
    </Sidebar>
  );
}

function NavRow({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = ICONS[item.title] ?? LayoutDashboardIcon;
  const label = item.enabled ? item.title : `${item.title} (soon)`;

  if (!item.enabled) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton tooltip={label} disabled>
          <Icon />
          <span>{item.title}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  }

  return (
    <SidebarMenuItem>
      <SidebarMenuButton tooltip={item.title} isActive={active} render={<Link href={item.href} />}>
        <Icon />
        <span>{item.title}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function initials(name: string): string {
  const letters = name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "");
  return letters.join("") || "OC";
}

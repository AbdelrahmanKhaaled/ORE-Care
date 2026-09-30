"use client";

import { ChevronDownIcon, ChevronRightIcon, LogOutIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { ThemeToggle } from "@/components/layout/theme-toggle";
import { BrandEmblem } from "@/components/shared/brand-logo";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { useLogout } from "@/features/auth/hooks/use-logout";
import { MAIN_NAV } from "@/lib/constants";
import { useAuthStore } from "@/stores/auth.store";

export function DashboardHeader() {
  const pathname = usePathname();
  const user = useAuthStore((state) => state.user);
  const { logout, pending } = useLogout();
  const [confirmLogout, setConfirmLogout] = useState(false);

  const current =
    MAIN_NAV.find((item) => (item.href === "/" ? pathname === "/" : pathname.startsWith(item.href))) ?? MAIN_NAV[0];

  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b border-border/80 bg-card/85 px-3 backdrop-blur-md supports-[backdrop-filter]:bg-card/70 md:px-5">
      <SidebarTrigger aria-label="Toggle navigation" className="size-9 rounded-lg" />
      <Separator orientation="vertical" className="mx-1 hidden h-5 sm:block" />

      <div className="flex min-w-0 items-center gap-2 md:hidden">
        <BrandEmblem size={28} />
      </div>

      <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-sm sm:flex">
        <span className="text-muted-foreground">{current.group}</span>
        <ChevronRightIcon className="size-3.5 text-muted-foreground/60" aria-hidden="true" />
        <span aria-current="page" className="truncate font-semibold text-foreground">
          {current.title}
        </span>
      </nav>

      <div className="ms-auto flex items-center gap-1">
        <ThemeToggle />
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button type="button" variant="ghost" className="h-9 gap-2 rounded-lg px-1.5 md:px-2" aria-label="Account menu" />
            }
          >
            <Avatar size="sm">
              <AvatarFallback className="bg-primary/10 text-[11px] font-semibold text-primary">
                {initials(user?.fullName ?? "Admin")}
              </AvatarFallback>
            </Avatar>
            <span className="hidden max-w-[160px] truncate text-sm font-medium lg:inline">{user?.fullName ?? "Account"}</span>
            <ChevronDownIcon className="hidden size-3.5 text-muted-foreground lg:inline" aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="flex flex-col gap-1">
                <span className="truncate">{user?.fullName ?? "Administrator"}</span>
                <span className="truncate text-xs font-normal text-muted-foreground">{user?.email ?? "No email"}</span>
                {user ? (
                  <Badge variant="secondary" className="w-fit">
                    {user.role === "SUPER_ADMIN" ? "Super Admin" : "Admin"}
                  </Badge>
                ) : null}
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setConfirmLogout(true)}>
              <LogOutIcon aria-hidden="true" />
              Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <ConfirmDialog
        open={confirmLogout}
        title="Sign out"
        description="You will need your email and password to open the dashboard again."
        confirmLabel="Sign out"
        pending={pending}
        onConfirm={logout}
        onOpenChange={setConfirmLogout}
      />
    </header>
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

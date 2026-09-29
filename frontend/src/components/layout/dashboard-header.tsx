"use client";

import { BellIcon, LogOutIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { ThemeToggle } from "@/components/layout/theme-toggle";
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
import { Input } from "@/components/ui/input";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { notifyError } from "@/lib/notify";
import { logoutAdmin } from "@/services/auth.service";
import { useAuthStore } from "@/stores/auth.store";

export function DashboardHeader() {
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
    <header className="flex h-14 items-center gap-3 border-b bg-card px-3 md:px-4">
      <SidebarTrigger />
      <div className="hidden min-w-0 flex-1 sm:block sm:max-w-sm">
        <Input type="search" placeholder="Search" aria-label="Search" readOnly />
      </div>
      <div className="ms-auto flex items-center gap-1">
        <Button type="button" variant="ghost" size="icon" aria-label="Notifications">
          <BellIcon />
        </Button>
        <ThemeToggle />
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button type="button" variant="ghost" className="gap-2 px-2" aria-label="Account menu">
                <Avatar size="sm">
                  <AvatarFallback>{initials(user?.fullName ?? "Admin")}</AvatarFallback>
                </Avatar>
                <span className="hidden text-sm font-medium md:inline">{user?.fullName ?? "Account"}</span>
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="flex flex-col gap-1">
                <span>{user?.fullName ?? "Administrator"}</span>
                <span className="text-xs font-normal text-muted-foreground">{user?.email ?? "No email"}</span>
                {user ? <Badge variant="secondary">{user.role}</Badge> : null}
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setConfirmLogout(true)}>
              <LogOutIcon />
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
        onConfirm={handleLogout}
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

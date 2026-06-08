import React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  SidebarProvider,
  SidebarTrigger,
  SidebarInset,
} from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { ThemeToggle } from "@/components/theme-toggle";
import { NotificationBell } from "@/components/NotificationBell";
import { HeaderCartIcon, HeaderUserMenu } from "@/components/HeaderUserMenu";
import { useAuth } from "@/hooks/use-auth";
import type { MemberProfile, UserRole } from "@shared/schema";
import { resolveAppRole } from "@/lib/role-utils";

async function fetchProfile(): Promise<MemberProfile | null> {
  const response = await fetch("/api/profile", { credentials: "include" });
  if (!response.ok) {
    if (response.status === 401) return null;
    throw new Error("Failed to fetch profile");
  }

  const data = await response.json();
  const user = data.user || data;

  let role = "member";
  if (user.wpRoles && Array.isArray(user.wpRoles)) {
    role = resolveAppRole(user.wpRoles);
  }

  const userEmail = (typeof user.email === "string" ? user.email : "").toLowerCase().trim();
  const TRUSTEE_EMAILS = new Set(["blake@forgottenformula.com"]);
  const TRUSTEE_ROLES = new Set([
    "trustee",
    "ff_trustee",
    "pma_trustee",
    "admin",
    "administrator",
    "shop_manager",
  ]);
  const wpRolesArr = Array.isArray(user.wpRoles)
    ? user.wpRoles.map((r: string) => (r || "").toLowerCase().trim())
    : [];
  if (TRUSTEE_EMAILS.has(userEmail) || wpRolesArr.some((r: string) => TRUSTEE_ROLES.has(r))) {
    role = "trustee";
  }

  return { ...user, role } as MemberProfile;
}

export function AppLayout({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAuth();

  const { data: profile } = useQuery<MemberProfile | null>({
    queryKey: ["/api/profile"],
    queryFn: fetchProfile,
    enabled: isAuthenticated,
  });

  const userRole: UserRole = (profile?.role as UserRole) || "member";

  const sidebarStyle = {
    "--sidebar-width": "18rem",
    "--sidebar-width-icon": "3.5rem",
  } as React.CSSProperties;

  return (
    <SidebarProvider style={sidebarStyle}>
      <div className="flex h-screen w-full">
        <AppSidebar userRole={userRole} />
        <SidebarInset className="flex flex-1 flex-col">
          <header
            data-testid="app-header"
            className="sticky top-0 z-50 flex h-14 items-center justify-between gap-4 border-b bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/60"
          >
            <SidebarTrigger data-testid="button-sidebar-toggle" />
            <div className="flex items-center gap-2">
              <HeaderCartIcon />
              <NotificationBell />
              <ThemeToggle />
              <HeaderUserMenu />
            </div>
          </header>
          <main data-testid="app-main" className="flex flex-1 flex-col min-h-0">
            {children}
          </main>
        </SidebarInset>
      </div>
    </SidebarProvider>
  );
}

export default AppLayout;

import { Link, useLocation } from "wouter";
import { NETWORK_CONFIG } from "@shared/networkConfig";
import { Building2, FileText, Bot, LayoutDashboard, Plus, ChevronDown, Sparkles, UserPlus, PlayCircle, ExternalLink, MessageSquare, Map, Clipboard, Check, Shield, Gavel, LogOut, ClipboardCheck, Bell } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarHeader,
  SidebarFooter,
} from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { Pma } from "@shared/schema";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { useState } from "react";
import { useToast } from "@/hooks/use-toast";

const mainNavItems = [
  { title: "Dashboard", url: "/", icon: LayoutDashboard },
  { title: "PMA Rules", url: "/rules", icon: Gavel },
  { title: "PMA Summary", url: "/admin/pma-summary", icon: Shield },
  { title: "Approval Queue", url: "/admin/approval-queue", icon: ClipboardCheck },
  { title: "Messages", url: "/admin/messages", icon: MessageSquare },
  { title: "Filing Guide", url: "/guide", icon: PlayCircle },
  { title: "Member Portal", url: "/portal", icon: ExternalLink },
  { title: "Onboarding", url: "/onboarding", icon: UserPlus },
  { title: "PMA Agent", url: "/agent", icon: Sparkles },
  { title: "AI Legal Assistant", url: "/assistant", icon: Bot },
  { title: "Site Map", url: "/admin/sitemap", icon: Map },
];

export function AppSidebar() {
  const [location] = useLocation();
  const [pmasOpen, setPmasOpen] = useState(true);
  const [clinicsOpen, setClinicsOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const { toast } = useToast();

  const { data: pmas = [] } = useQuery<Pma[]>({
    queryKey: ["/api/pmas"],
  });

  const { data: pendingStats } = useQuery<{ pendingCount: number; verifiedCount: number; totalPending: number }>({
    queryKey: ["/api/document-submissions/stats/pending-count"],
    refetchInterval: 30000,
  });

  const parentPmas = pmas.filter((p) => !p.parentId);
  const clinicPmas = pmas.filter((p) => p.parentId !== null).sort((a, b) => a.name.localeCompare(b.name));

  const copyPortalLink = async (pma: Pma) => {
    let invite: string | undefined;
    try {
      const r = await fetch(`/api/admin/pmas/${pma.id}/portal-link`, { credentials: "include" });
      if (r.ok) {
        const data = await r.json();
        invite = data?.invite;
      }
    } catch {}
    const url = invite
      ? `${window.location.origin}/portal/${pma.id}?invite=${encodeURIComponent(invite)}`
      : `${window.location.origin}/portal/${pma.id}`;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        // Fallback for older browsers
        const textArea = document.createElement("textarea");
        textArea.value = url;
        textArea.style.position = "fixed";
        textArea.style.left = "-999999px";
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand("copy");
        document.body.removeChild(textArea);
      }
      setCopiedId(pma.id);
      toast({ title: "Link Copied", description: `${pma.name} portal link copied!` });
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      toast({ title: "Copy Failed", description: "Please copy the link manually", variant: "destructive" });
    }
  };

  return (
    <Sidebar>
      <SidebarHeader className="p-4 border-b border-sidebar-border">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-primary flex items-center justify-center">
            <Building2 className="h-5 w-5 text-primary-foreground" />
          </div>
          <div className="flex flex-col">
            <span className="font-semibold text-sm">{NETWORK_CONFIG.branding.moduleName}</span>
            <span className="text-xs text-muted-foreground">{NETWORK_CONFIG.branding.appName}</span>
          </div>
        </div>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Navigation</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {mainNavItems.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton asChild data-active={location === item.url}>
                    <Link href={item.url} data-testid={`link-nav-${item.title.toLowerCase().replace(/\s+/g, "-")}`}>
                      <item.icon className="h-4 w-4" />
                      <span className="flex-1">{item.title}</span>
                      {item.title === "Approval Queue" && pendingStats && pendingStats.totalPending > 0 && (
                        <Badge variant="destructive" className="ml-auto text-xs px-1.5 min-w-[20px] justify-center" data-testid="badge-pending-submissions">
                          {pendingStats.totalPending}
                        </Badge>
                      )}
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <Collapsible open={pmasOpen} onOpenChange={setPmasOpen}>
            <div className="flex items-center justify-between px-2">
              <SidebarGroupLabel className="p-0">PMAs</SidebarGroupLabel>
              <CollapsibleTrigger asChild>
                <Button variant="ghost" size="icon" className="h-6 w-6" data-testid="button-toggle-pmas">
                  <ChevronDown className={`h-3 w-3 transition-transform ${pmasOpen ? "" : "-rotate-90"}`} />
                </Button>
              </CollapsibleTrigger>
            </div>
            <CollapsibleContent>
              <SidebarGroupContent>
                <SidebarMenu>
                  {parentPmas.map((pma) => {
                    const children = pmas.filter((p) => p.parentId === pma.id);
                    return (
                      <div key={pma.id}>
                        <SidebarMenuItem>
                          <SidebarMenuButton asChild data-active={location === `/pma/${pma.id}`}>
                            <Link href={`/pma/${pma.id}`} data-testid={`link-pma-${pma.id}`}>
                              <Building2 className="h-4 w-4" />
                              <span className="truncate">{pma.name}</span>
                            </Link>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                        {children.length > 0 && (
                          <div className="pl-6 border-l border-sidebar-border ml-4 mt-1 space-y-1">
                            {children.map((child) => (
                              <SidebarMenuItem key={child.id}>
                                <SidebarMenuButton asChild data-active={location === `/pma/${child.id}`} className="text-sm">
                                  <Link href={`/pma/${child.id}`} data-testid={`link-pma-${child.id}`}>
                                    <FileText className="h-3 w-3" />
                                    <span className="truncate">{child.name}</span>
                                  </Link>
                                </SidebarMenuButton>
                              </SidebarMenuItem>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </CollapsibleContent>
          </Collapsible>
        </SidebarGroup>

        <SidebarGroup>
          <Collapsible open={clinicsOpen} onOpenChange={setClinicsOpen}>
            <div className="flex items-center justify-between px-2">
              <SidebarGroupLabel className="p-0">Clinic Portals</SidebarGroupLabel>
              <CollapsibleTrigger asChild>
                <Button variant="ghost" size="icon" className="h-6 w-6" data-testid="button-toggle-clinics">
                  <ChevronDown className={`h-3 w-3 transition-transform ${clinicsOpen ? "" : "-rotate-90"}`} />
                </Button>
              </CollapsibleTrigger>
            </div>
            <CollapsibleContent>
              <SidebarGroupContent>
                <SidebarMenu>
                  {clinicPmas.map((clinic) => (
                    <SidebarMenuItem key={clinic.id}>
                      <div className="flex items-center gap-1 w-full">
                        <SidebarMenuButton asChild className="flex-1" data-active={location === `/portal/${clinic.id}`}>
                          <Link href={`/portal/${clinic.id}`} data-testid={`link-portal-${clinic.id}`}>
                            <ExternalLink className="h-3 w-3" />
                            <span className="truncate text-sm">{clinic.name}</span>
                          </Link>
                        </SidebarMenuButton>
                        <Button 
                          variant="ghost" 
                          size="icon" 
                          className="h-6 w-6 shrink-0"
                          onClick={() => copyPortalLink(clinic)}
                          data-testid={`button-copy-portal-${clinic.id}`}
                        >
                          {copiedId === clinic.id ? (
                            <Check className="h-3 w-3 text-green-500" />
                          ) : (
                            <Clipboard className="h-3 w-3" />
                          )}
                        </Button>
                      </div>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </CollapsibleContent>
          </Collapsible>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="p-4 border-t border-sidebar-border space-y-2">
        <Link href="/pma/new">
          <Button className="w-full gap-2" data-testid="button-new-pma">
            <Plus className="h-4 w-4" />
            New Divisional PMA
          </Button>
        </Link>
        <Button
          variant="ghost"
          className="w-full gap-2 text-muted-foreground"
          data-testid="button-logout"
          onClick={async () => {
            try {
              await apiRequest("POST", "/api/logout");
              queryClient.invalidateQueries({ queryKey: ["/api/user"] });
            } catch {}
          }}
        >
          <LogOut className="h-4 w-4" />
          Sign Out
        </Button>
      </SidebarFooter>
    </Sidebar>
  );
}

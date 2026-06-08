import { useEffect } from "react";
import { Switch, Route, Router, useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { Loader2 } from "lucide-react";

const RAW_BASE = (import.meta as any).env?.BASE_URL || "/";
// wouter wants the base WITHOUT a trailing slash and WITH a leading slash.
const ROUTER_BASE = (() => {
  const trimmed = RAW_BASE.replace(/\/+$/, "");
  if (!trimmed || trimmed === "") return "";
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
})();
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";
import { ThemeProvider } from "@/components/ThemeProvider";
import { ThemeToggle } from "@/components/ThemeToggle";
import NotFound from "@/pages/not-found";
import Dashboard from "@/pages/Dashboard";
import PmaDetail from "@/pages/PmaDetail";
import NewPma from "@/pages/NewPma";
import AiAssistant from "@/pages/AiAssistant";
import PmaAgent from "@/pages/PmaAgent";
import Onboarding from "@/pages/Onboarding";
import MemberPortal from "@/pages/MemberPortal";
import PortalLanding from "@/pages/PortalLanding";
import FilingGuide from "@/pages/FilingGuide";
import PrintableChecklist from "@/pages/PrintableChecklist";
import AdminMessages from "@/pages/AdminMessages";
import AdminSiteMap from "@/pages/AdminSiteMap";
import AdminPmaSummary from "@/pages/AdminPmaSummary";
import PmaRules from "@/pages/PmaRules";
import AdminApprovalQueue from "@/pages/AdminApprovalQueue";
import PortalDocuments from "@/pages/PortalDocuments";

const PUBLIC_PATHS = ["/portal", "/rules", "/guide", "/printable-checklist"];

function isPublicPath(path: string): boolean {
  if (PUBLIC_PATHS.includes(path)) return true;
  if (path.startsWith("/portal/")) return true;
  return false;
}

function PublicRouter() {
  return (
    <Switch>
      <Route path="/portal" component={PortalLanding} />
      <Route path="/portal/:pmaId/documents" component={PortalDocuments} />
      <Route path="/portal/:pmaId" component={MemberPortal} />
      <Route path="/guide" component={FilingGuide} />
      <Route path="/printable-checklist" component={PrintableChecklist} />
      <Route path="/rules" component={PmaRules} />
      <Route component={NotFound} />
    </Switch>
  );
}

function TrusteeRouter() {
  return (
    <Switch>
      <Route path="/" component={Dashboard} />
      <Route path="/dashboard" component={Dashboard} />
      <Route path="/pma/new" component={NewPma} />
      <Route path="/pma/:id" component={PmaDetail} />
      <Route path="/assistant" component={AiAssistant} />
      <Route path="/agent" component={PmaAgent} />
      <Route path="/onboarding" component={Onboarding} />
      <Route path="/portal" component={PortalLanding} />
      <Route path="/portal/:pmaId/documents" component={PortalDocuments} />
      <Route path="/portal/:pmaId" component={MemberPortal} />
      <Route path="/guide" component={FilingGuide} />
      <Route path="/printable-checklist" component={PrintableChecklist} />
      <Route path="/rules" component={PmaRules} />
      <Route path="/admin" component={Dashboard} />
      <Route path="/admin/messages" component={AdminMessages} />
      <Route path="/admin/sitemap" component={AdminSiteMap} />
      <Route path="/admin/pma-summary" component={AdminPmaSummary} />
      <Route path="/admin/approval-queue" component={AdminApprovalQueue} />
      <Route component={NotFound} />
    </Switch>
  );
}

function TrusteeApp() {
  const style = {
    "--sidebar-width": "18rem",
    "--sidebar-width-icon": "4rem",
  };

  return (
    <SidebarProvider style={style as React.CSSProperties}>
      <div className="flex h-screen w-full" data-app-layout="main">
        <AppSidebar />
        <div className="flex flex-col flex-1 min-w-0" data-app-layout="content">
          <header
            className="flex items-center justify-between h-14 px-4 border-b shrink-0 print:hidden"
            data-app-layout="header"
          >
            <SidebarTrigger data-testid="button-sidebar-toggle" />
            <ThemeToggle />
          </header>
          <main className="flex-1 overflow-auto" data-app-layout="page">
            <TrusteeRouter />
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}

function AppContent() {
  const [location, setLocation] = useLocation();
  const { isLoading, isTrustee } = useAuth();

  // Public PMA portal pages always render without the trustee chrome.
  const onPublicPath = isPublicPath(location);

  // Non-trustee visitors (beta-test doctors, anonymous link-followers, etc.)
  // are bounced to the public portal landing if they try to load a trustee
  // route. Server-side `requireRole` still rejects API calls; this is the
  // matching UI gate so the trustee dashboard is never even rendered.
  useEffect(() => {
    if (isLoading) return;
    if (onPublicPath) return;
    if (!isTrustee) setLocation("/portal");
  }, [isLoading, isTrustee, onPublicPath, setLocation]);

  if (onPublicPath) return <PublicRouter />;

  if (isLoading || !isTrustee) {
    return (
      <div className="flex h-screen w-full items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return <TrusteeApp />;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <TooltipProvider>
          <Router base={ROUTER_BASE}>
            <AppContent />
          </Router>
          <Toaster />
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link } from "wouter";
import { PageMeta } from "@/components/PageMeta";
import { 
  LayoutDashboard, Building2, Users, Bot, FileText, 
  ClipboardList, Mail, ExternalLink, Shield, Map,
  UserPlus, Printer, BookOpen, Scale
} from "lucide-react";

interface PageInfo {
  path: string;
  name: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  category: "admin" | "portal" | "public" | "tools";
}

const pages: PageInfo[] = [
  // Admin Pages
  {
    path: "/",
    name: "Dashboard",
    description: "Main admin dashboard with compliance overview and clinic management",
    icon: LayoutDashboard,
    category: "admin"
  },
  {
    path: "/pma/new",
    name: "New PMA",
    description: "Create a new PMA (parent or divisional)",
    icon: Building2,
    category: "admin"
  },
  {
    path: "/onboarding",
    name: "Clinic Onboarding",
    description: "Onboard new clinics to the FFPMA network",
    icon: UserPlus,
    category: "admin"
  },
  {
    path: "/admin/messages",
    name: "Admin Messages",
    description: "View and respond to clinic contact form submissions",
    icon: Mail,
    category: "admin"
  },
  {
    path: "/admin/pma-summary",
    name: "PMA Summary & Checklist",
    description: "Complete overview of PMA network structure, legal protections, compliance checklist, and onboarding steps",
    icon: Shield,
    category: "admin"
  },
  {
    path: "/rules",
    name: "PMA Rules & Governance",
    description: "PMA law, constitutional enforcement rules, $10 fee requirement, everyone-signs policy, and must-have paperwork",
    icon: Shield,
    category: "admin"
  },
  {
    path: "/admin/sitemap",
    name: "Site Map",
    description: "This page - overview of all pages in the application",
    icon: Map,
    category: "admin"
  },
  // Portal Pages
  {
    path: "/portal",
    name: "Portal Landing",
    description: "Single shareable link where clinics select their clinic and enter the filing portal",
    icon: Shield,
    category: "portal"
  },
  {
    path: "/portal/:pmaId",
    name: "Member Portal",
    description: "5-step filing wizard for clinics (Clinic Info → Officers → Governance → Documents → EIN)",
    icon: FileText,
    category: "portal"
  },
  // Tools
  {
    path: "/agent",
    name: "PMA Agent",
    description: "AI-powered PMA automation agent for document generation and compliance tasks",
    icon: Bot,
    category: "tools"
  },
  {
    path: "/assistant",
    name: "AI Assistant",
    description: "Chat with AI for PMA questions and guidance",
    icon: Bot,
    category: "tools"
  },
  {
    path: "/guide",
    name: "Filing Guide",
    description: "Step-by-step guide explaining the PMA filing process",
    icon: BookOpen,
    category: "tools"
  },
  {
    path: "/printable-checklist",
    name: "Printable Checklist",
    description: "Print-friendly filing checklist for clinics",
    icon: Printer,
    category: "tools"
  },
];

const categoryLabels = {
  admin: { label: "Admin Pages", color: "bg-blue-500" },
  portal: { label: "Portal Pages (Shareable)", color: "bg-green-500" },
  tools: { label: "Tools & Guides", color: "bg-purple-500" },
  public: { label: "Public Pages", color: "bg-orange-500" },
};

export default function AdminSiteMap() {
  const groupedPages = pages.reduce((acc, page) => {
    if (!acc[page.category]) acc[page.category] = [];
    acc[page.category].push(page);
    return acc;
  }, {} as Record<string, PageInfo[]>);

  return (
    <div className="container mx-auto p-6 max-w-5xl">
      <PageMeta title="Site Map" description="Navigate all admin pages and features of the PMA Filing Manager." />
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-12 h-12 rounded-lg bg-primary flex items-center justify-center">
            <Map className="h-6 w-6 text-primary-foreground" />
          </div>
          <div>
            <h1 className="text-2xl font-bold">Admin Site Map</h1>
            <p className="text-muted-foreground">All pages in the PMA Filing Manager application</p>
          </div>
        </div>
      </div>

      <div className="space-y-8">
        {Object.entries(categoryLabels).map(([category, { label, color }]) => {
          const categoryPages = groupedPages[category];
          if (!categoryPages?.length) return null;

          return (
            <div key={category}>
              <div className="flex items-center gap-2 mb-4">
                <div className={`w-3 h-3 rounded-full ${color}`} />
                <h2 className="text-lg font-semibold">{label}</h2>
                <Badge variant="secondary">{categoryPages.length} pages</Badge>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                {categoryPages.map((page) => {
                  const Icon = page.icon;
                  const isParameterized = page.path.includes(":");
                  
                  return (
                    <Card key={page.path} className="hover-elevate">
                      <CardHeader className="pb-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Icon className="h-5 w-5 text-muted-foreground" />
                            <CardTitle className="text-base">{page.name}</CardTitle>
                          </div>
                          {isParameterized ? (
                            <Badge variant="outline" className="text-xs">Dynamic</Badge>
                          ) : (
                            <Link href={page.path}>
                              <Button size="sm" variant="ghost" data-testid={`link-${page.path.replace(/\//g, "-")}`}>
                                <ExternalLink className="h-4 w-4" />
                              </Button>
                            </Link>
                          )}
                        </div>
                      </CardHeader>
                      <CardContent>
                        <CardDescription>{page.description}</CardDescription>
                        <code className="text-xs text-muted-foreground mt-2 block">
                          {page.path}
                        </code>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Quick Links Section */}
      <Card className="mt-8 border-primary/20 bg-primary/5">
        <CardHeader>
          <CardTitle className="text-lg">Quick Share Links</CardTitle>
          <CardDescription>
            These are the main URLs to share with clinics
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between p-3 bg-background rounded-lg border">
            <div>
              <p className="font-medium">Universal Portal Link</p>
              <p className="text-sm text-muted-foreground">Clinics select their clinic from dropdown</p>
            </div>
            <code className="text-sm bg-muted px-2 py-1 rounded">/portal</code>
          </div>
          <div className="flex items-center justify-between p-3 bg-background rounded-lg border">
            <div>
              <p className="font-medium">Direct Clinic Portal</p>
              <p className="text-sm text-muted-foreground">Send specific clinic directly to their portal</p>
            </div>
            <code className="text-sm bg-muted px-2 py-1 rounded">/portal/[pmaId]</code>
          </div>
          <div className="flex items-center justify-between p-3 bg-background rounded-lg border">
            <div>
              <p className="font-medium">Filing Guide</p>
              <p className="text-sm text-muted-foreground">Step-by-step instructions for clinics</p>
            </div>
            <code className="text-sm bg-muted px-2 py-1 rounded">/guide</code>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

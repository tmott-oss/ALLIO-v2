import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import { PageMeta } from "@/components/PageMeta";
import { 
  Shield, Building2, FileText, Users, CheckCircle, AlertTriangle,
  Scale, Lock, Globe, Landmark, ClipboardCheck, BookOpen, ArrowRight, Printer, Loader2
} from "lucide-react";
import type { Pma } from "@shared/schema";

interface ChecklistItem {
  title: string;
  description: string;
  status: "required" | "recommended" | "ongoing";
  category: "setup" | "governance" | "compliance" | "onboarding";
}

const adminChecklist: ChecklistItem[] = [
  {
    title: "1. Articles of Association (MUST mention 1st/14th Amendments)",
    description: "MUST-HAVE DOCUMENT: Each clinic's Articles must EXPLICITLY invoke First Amendment (freedom of association) and Fourteenth Amendment (due process, equal protection) protections. Must reference Forgotten Formula PMA as the Mother PMA. No approval without this.",
    status: "required",
    category: "setup"
  },
  {
    title: "2. Bylaws — The \"Law of the Land\"",
    description: "MUST-HAVE DOCUMENT: Comprehensive governance bylaws that enforce private domain rules, $10 mandatory membership fee, everyone-signs policy, and constitutional protections.",
    status: "required",
    category: "setup"
  },
  {
    title: "3. Member Contract (Signed + $10 Paid)",
    description: "MUST-HAVE DOCUMENT: EVERY person inside clinic walls — doctors, nurses, staff, patients — must sign the member contract AND pay the $10 fee. The $10 is the legal gatekeeper from public to private domain. No exceptions, no buddy passes.",
    status: "required",
    category: "setup"
  },
  {
    title: "4. IRS CP 575 Letter (Official EIN Letter)",
    description: "MUST-HAVE DOCUMENT: The ACTUAL CP 575 letter from the IRS confirming the EIN. Not a screenshot, not a printout from IRS.gov — the real letter. Each clinic must have its own EIN.",
    status: "required",
    category: "setup"
  },
  {
    title: "5. Form 8832 (Entity Classification Election)",
    description: "MUST-HAVE DOCUMENT: Filed with the clinic's OWN EIN to transition from non-profit EIN status to a for-profit unincorporated private association taxable at 21% flat corporate rate (Form 1120). Each clinic files independently — the Mother PMA is never exposed to the IRS.",
    status: "required",
    category: "compliance"
  },
  {
    title: "Network Membership Agreement signed",
    description: "Agreement between the clinic and Forgotten Formula PMA establishing the divisional relationship. Covers constitutional protections, obligations, and independence.",
    status: "required",
    category: "setup"
  },
  {
    title: "Everyone Signs Policy enforced",
    description: "ALL persons inside clinic walls must be signed, dues-paying members: doctors, nurses, admin staff, temporary workers, AND patients. An unsigned person breaches the private domain.",
    status: "required",
    category: "compliance"
  },
  {
    title: "$10 Membership Fee collected from ALL members",
    description: "The $10 fee is the legal instrument that moves a person from the public domain to the private domain. It is NEVER optional — not for family, friends, or trial visits. No fee = no member = no protection.",
    status: "required",
    category: "compliance"
  },
  {
    title: "Form 1120 filed annually",
    description: "Federal income tax return filed annually by April 15. Each clinic files its own Form 1120 using its own EIN as an association taxable as a corporation.",
    status: "ongoing",
    category: "compliance"
  },
  {
    title: "Regular governance meetings held",
    description: "Each clinic must hold meetings per their Bylaws (typically quarterly). Minutes must be documented and kept on file within the private domain.",
    status: "ongoing",
    category: "governance"
  },
  {
    title: "Membership records maintained",
    description: "Keep records of ALL signed member contracts, $10 membership fees collected, and member roster updated. Every person in the clinic must be accounted for.",
    status: "ongoing",
    category: "governance"
  },
  {
    title: "Separate financial records",
    description: "Each clinic maintains its own financial records, bank accounts, and accounting separate from the Mother PMA and other clinics.",
    status: "ongoing",
    category: "governance"
  },
];

const statusColors = {
  required: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
  recommended: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200",
  ongoing: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
};

const statusLabels = {
  required: "Required",
  recommended: "Recommended",
  ongoing: "Ongoing",
};

const categoryLabels = {
  setup: "Initial Setup",
  governance: "Governance & Records",
  compliance: "Tax & Compliance",
  onboarding: "Clinic Onboarding",
};

export default function AdminPmaSummary() {
  const { data: pmas = [], isLoading } = useQuery<Pma[]>({
    queryKey: ["/api/pmas"],
  });

  const parentPma = pmas.find(p => !p.parentId && p.name.includes("Forgotten Formula"));
  const clinicPmas = pmas.filter(p => p.parentId);
  const clinicsWithEin = clinicPmas.filter(p => p.ein);
  const clinicsFullyCompliant = clinicPmas.filter(p => p.status === "active" && p.ein);

  if (isLoading) {
    return (
      <div className="container mx-auto p-6 max-w-5xl flex items-center justify-center min-h-[50vh]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="container mx-auto p-6 max-w-5xl">
      <PageMeta title="PMA Summary" description="Comprehensive overview of the Forgotten Formula PMA network structure and compliance." />
      <div className="mb-8">
        <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-lg bg-primary flex items-center justify-center">
              <Shield className="h-6 w-6 text-primary-foreground" />
            </div>
            <div>
              <h1 className="text-2xl font-bold" data-testid="text-page-title">PMA Network Summary & Compliance Guide</h1>
              <p className="text-muted-foreground">Complete overview of the Forgotten Formula PMA structure, legal protections, and admin checklist</p>
            </div>
          </div>
          <Button
            variant="outline"
            onClick={() => window.print()}
            className="print:hidden gap-2"
            data-testid="button-print-summary"
          >
            <Printer className="h-4 w-4" />
            Print Summary
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <Card>
          <CardContent className="pt-6 text-center">
            <div className="text-3xl font-bold" data-testid="text-total-clinics">{clinicPmas.length}</div>
            <p className="text-sm text-muted-foreground">Total Clinics</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6 text-center">
            <div className="text-3xl font-bold text-green-600" data-testid="text-clinics-with-ein">{clinicsWithEin.length}</div>
            <p className="text-sm text-muted-foreground">Have EIN</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6 text-center">
            <div className="text-3xl font-bold text-blue-600" data-testid="text-fully-compliant">{clinicsFullyCompliant.length}</div>
            <p className="text-sm text-muted-foreground">Fully Compliant</p>
          </CardContent>
        </Card>
      </div>

      <div className="space-y-8">
        <Card data-testid="card-network-structure">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="w-5 h-5" />
              PMA Network Structure
            </CardTitle>
            <CardDescription>How the Mother PMA and affiliate clinic relationship works and why it protects everyone</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid md:grid-cols-2 gap-6">
              <div className="space-y-3">
                <h3 className="font-semibold flex items-center gap-2">
                  <Landmark className="w-4 h-4 text-primary" />
                  Mother PMA
                </h3>
                <div className="bg-muted rounded-lg p-4 space-y-2">
                  <p className="font-medium">{parentPma?.name || "Forgotten Formula PMA"}</p>
                  <p className="text-sm text-muted-foreground">Trustee: Michael Blake</p>
                  <p className="text-sm text-muted-foreground">Address: 6904 Edgefield Dr., Denton, TX 76210</p>
                </div>
                <p className="text-sm text-muted-foreground">
                  The Mother PMA provides the constitutional framework, governance model, and network 
                  infrastructure. It does not operate clinics directly.
                </p>
              </div>
              <div className="space-y-3">
                <h3 className="font-semibold flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-primary" />
                  Divisional Clinics
                </h3>
                <div className="bg-muted rounded-lg p-4 space-y-2">
                  <p className="font-medium">{clinicPmas.length} Clinics Across Multiple States</p>
                  <p className="text-sm text-muted-foreground">Each with its own EIN, Articles, and Bylaws</p>
                  <p className="text-sm text-muted-foreground">Separate legal entities from Mother PMA</p>
                  <p className="text-sm text-muted-foreground">Affiliated through Network Agreement</p>
                </div>
                <p className="text-sm text-muted-foreground">
                  Each clinic is a separate divisional PMA that operates independently under the 
                  FFPMA framework. Issues at one clinic do not affect the parent or other clinics.
                </p>
              </div>
            </div>

            <div className="border-t pt-4">
              <h3 className="font-semibold mb-3 flex items-center gap-2">
                <ArrowRight className="w-4 h-4" />
                Relationship Summary
              </h3>
              <p className="text-sm text-muted-foreground">
                Each clinic is connected to the Forgotten Formula PMA network through the <strong>Network Affiliation Agreement</strong> — 
                the only legal instrument establishing the affiliate relationship. Each clinic files Form 8832 independently 
                with their own EIN to transition from non-profit EIN status to for-profit association at 21% flat rate. Every clinic maintains complete operational 
                independence with its own governance, financial records, and legal standing. The relationship is an 
                <strong>affiliation</strong>, not an employer-employee or franchisor-franchisee arrangement.
              </p>
            </div>
          </CardContent>
        </Card>

        <Card data-testid="card-legal-protections">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Scale className="w-5 h-5" />
              Legal Protections
            </CardTitle>
            <CardDescription>Constitutional and structural protections built into every PMA in the network</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid md:grid-cols-2 gap-4">
              <div className="border rounded-lg p-4 space-y-2">
                <h4 className="font-semibold flex items-center gap-2">
                  <Shield className="w-4 h-4 text-blue-600" />
                  1st Amendment Protection
                </h4>
                <p className="text-sm text-muted-foreground">
                  PMAs operate under the right to free association guaranteed by the First Amendment. 
                  Members voluntarily join a private association, choosing to receive services 
                  outside the public domain regulatory framework.
                </p>
              </div>
              <div className="border rounded-lg p-4 space-y-2">
                <h4 className="font-semibold flex items-center gap-2">
                  <Shield className="w-4 h-4 text-blue-600" />
                  14th Amendment Protection
                </h4>
                <p className="text-sm text-muted-foreground">
                  The Fourteenth Amendment protects the right to contract privately and engage in 
                  lawful activities without undue government interference. PMA agreements are 
                  private contracts between consenting parties.
                </p>
              </div>
              <div className="border rounded-lg p-4 space-y-2">
                <h4 className="font-semibold flex items-center gap-2">
                  <Lock className="w-4 h-4 text-green-600" />
                  Separate Entity Protection
                </h4>
                <p className="text-sm text-muted-foreground">
                  Each clinic has its own EIN, Articles, Bylaws, and governance structure. 
                  This legal separation means issues, disputes, or liability at one clinic 
                  do not flow to the Mother PMA or to other clinics in the network.
                </p>
              </div>
              <div className="border rounded-lg p-4 space-y-2">
                <h4 className="font-semibold flex items-center gap-2">
                  <Globe className="w-4 h-4 text-purple-600" />
                  Private Domain Operations
                </h4>
                <p className="text-sm text-muted-foreground">
                  PMAs operate in the private domain, distinct from public commerce. Services 
                  are provided member-to-member under private contract. Members sign HIPAA waivers, 
                  acknowledging they are receiving services in a private capacity.
                </p>
              </div>
            </div>

            <div className="bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded-lg p-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
                <div>
                  <h4 className="font-semibold text-amber-800 dark:text-amber-200">Important Disclaimer</h4>
                  <p className="text-sm text-amber-700 dark:text-amber-300 mt-1">
                    This summary is for informational purposes and does not constitute legal advice. 
                    The PMA structure and documents should be reviewed by a qualified attorney 
                    familiar with Private Membership Associations in your state. Legal protections 
                    depend on proper implementation and ongoing compliance with governance requirements.
                  </p>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card data-testid="card-compliance-checklist">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ClipboardCheck className="w-5 h-5" />
              Admin Compliance Checklist
            </CardTitle>
            <CardDescription>Everything each clinic needs to do and maintain for proper PMA compliance</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {(["setup", "compliance", "governance"] as const).map(category => {
              const items = adminChecklist.filter(item => item.category === category);
              return (
                <div key={category} className="space-y-3">
                  <h3 className="font-semibold text-base border-b pb-2">{categoryLabels[category]}</h3>
                  <div className="space-y-3">
                    {items.map((item, idx) => (
                      <div key={idx} className="flex items-start gap-3 p-3 rounded-lg bg-muted/50" data-testid={`checklist-item-${category}-${idx}`}>
                        <CheckCircle className="w-4 h-4 text-muted-foreground mt-1 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-medium text-sm" data-testid={`text-checklist-title-${category}-${idx}`}>{item.title}</span>
                            <Badge variant="outline" className={`text-xs ${statusColors[item.status]}`}>
                              {statusLabels[item.status]}
                            </Badge>
                          </div>
                          <p className="text-sm text-muted-foreground mt-1">{item.description}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card data-testid="card-onboarding-steps">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="w-5 h-5" />
              Clinic Onboarding Steps
            </CardTitle>
            <CardDescription>What happens when a new clinic joins the FFPMA network</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {[
                {
                  step: 1,
                  title: "Clinic Added to System",
                  description: "Admin creates a new divisional PMA linked to Forgotten Formula PMA as the parent. Members (doctors/owners) are added with share percentages auto-calculated.",
                },
                {
                  step: 2,
                  title: "Portal Link Shared",
                  description: "Clinic receives their unique portal link (/portal/[id]) or uses the universal portal at /portal. This gives them access to the 5-step filing wizard.",
                },
                {
                  step: 3,
                  title: "Clinic Completes Portal",
                  description: "Clinic fills in their info (address, officers, governance), generates their legal documents (Articles, Bylaws, Member Contract, Network Agreement), and reviews everything.",
                },
                {
                  step: 4,
                  title: "EIN Application Filed",
                  description: "Clinic files Form SS-4 at IRS.gov using the pre-filled information from the portal. They receive their EIN instantly and enter it in the portal (locks permanently).",
                },
                {
                  step: 5,
                  title: "Form 8832 Filed",
                  description: "Clinic files Form 8832 with the IRS using their own EIN to transition from non-profit status to for-profit association taxable at 21% flat rate. This is the clinic's own document — the Mother PMA is never exposed to the IRS.",
                },
                {
                  step: 6,
                  title: "Ongoing Compliance",
                  description: "Clinic files Form 1120 annually, holds governance meetings, maintains member records, and keeps all documents on file at the clinic.",
                },
              ].map(item => (
                <div key={item.step} className="flex items-start gap-4" data-testid={`onboarding-step-${item.step}`}>
                  <div className="w-8 h-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-sm font-bold shrink-0">
                    {item.step}
                  </div>
                  <div className="flex-1 min-w-0 pb-4 border-b last:border-0">
                    <h4 className="font-semibold" data-testid={`text-onboarding-title-${item.step}`}>{item.title}</h4>
                    <p className="text-sm text-muted-foreground mt-1">{item.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card data-testid="card-key-documents">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <BookOpen className="w-5 h-5" />
              Key Documents Per Clinic
            </CardTitle>
            <CardDescription>Every clinic in the network should have these documents on file</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid md:grid-cols-2 gap-4">
              {[
                {
                  name: "Articles of Association",
                  description: "Founding document establishing the PMA under constitutional protections. Based on the FFPMA framework with 1st and 14th Amendment language.",
                  icon: FileText,
                },
                {
                  name: "Bylaws",
                  description: "Operational rules covering governance structure, meeting requirements, voting rights, membership policies, and dissolution procedures.",
                  icon: FileText,
                },
                {
                  name: "Member Contract ($10)",
                  description: "Patient membership agreement establishing the private relationship. Members pay $10 and sign acknowledging they are joining a private association.",
                  icon: Users,
                },
                {
                  name: "Network Membership Agreement",
                  description: "Contract between the clinic and FFPMA defining the affiliation relationship. Clarifies this is not an employer-employee or franchise arrangement.",
                  icon: Building2,
                },
                {
                  name: "IRS CP 575 Notice (EIN Letter)",
                  description: "The official EIN assignment letter from the IRS. Must be kept in permanent records and copies provided to future officers.",
                  icon: Landmark,
                },
                {
                  name: "Form 8832 (Entity Classification)",
                  description: "Filed with the clinic's own EIN to transition from non-profit EIN status to for-profit association taxable at 21% flat corporate rate (Form 1120). The Mother PMA is never exposed to the IRS.",
                  icon: FileText,
                },
              ].map((doc, idx) => (
                <div key={doc.name} className="flex items-start gap-3 p-3 border rounded-lg" data-testid={`document-item-${idx}`}>
                  <doc.icon className="w-4 h-4 text-muted-foreground mt-1 shrink-0" />
                  <div>
                    <h4 className="font-medium text-sm" data-testid={`text-document-name-${idx}`}>{doc.name}</h4>
                    <p className="text-xs text-muted-foreground mt-1">{doc.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="border-green-200 dark:border-green-800 bg-green-50/50 dark:bg-green-950/50" data-testid="card-protection-summary">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-green-800 dark:text-green-200">
              <CheckCircle className="w-5 h-5" />
              Why This Structure Protects Everyone
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm text-green-700 dark:text-green-300">
            <p>
              The Forgotten Formula PMA network is structured to provide maximum protection for 
              the Mother PMA, each individual clinic, and the patients they serve:
            </p>
            <ul className="space-y-3 list-none">
              <li className="flex items-start gap-2">
                <CheckCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span><strong>Separate legal entities</strong> — Each clinic has its own EIN, Articles, and Bylaws. Legal issues at one clinic cannot "pierce" up to the parent or across to other clinics.</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span><strong>Affiliation, not ownership</strong> — The Network Agreement establishes clinics as affiliates, not subsidiaries. The parent provides the framework, not operational control.</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span><strong>Constitutional foundation</strong> — Every document is built on 1st and 14th Amendment protections, establishing the private domain and right to contract freely.</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span><strong>Patient protection</strong> — Member contracts ensure patients knowingly and voluntarily join the private association, with HIPAA waivers acknowledging the private nature of services.</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span><strong>IRS compliance</strong> — Each clinic files its own tax returns (Form 1120) with its own EIN. Form 8832 is filed independently by each clinic to transition from non-profit to for-profit at 21% flat rate. The Network Affiliation Agreement is the only legal link between clinics and the mother PMA.</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle className="w-4 h-4 mt-0.5 shrink-0" />
                <span><strong>No fee structure</strong> — Michael Blake as Trustee provides the divisional PMA structure at no cost, reinforcing the affiliation (not franchise) relationship.</span>
              </li>
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

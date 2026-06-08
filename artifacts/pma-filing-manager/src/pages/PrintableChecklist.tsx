import { PageMeta } from "@/components/PageMeta";
import { 
  Printer, CheckSquare, Building2, Users, FileText, 
  Shield, Scale, Globe, Award, Phone, ArrowLeft,
  Clock, AlertCircle, CheckCircle
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { useLocation } from "wouter";

export default function PrintableChecklist() {
  const [, setLocation] = useLocation();

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="min-h-screen bg-background print:bg-white">
      <PageMeta title="Printable Checklist" description="Print a complete PMA filing checklist for your records." />
      <div className="bg-gradient-to-r from-primary/10 to-blue-500/10 border-b print:hidden">
        <div className="container mx-auto px-4 py-6">
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div className="flex items-center gap-4">
              <Button variant="ghost" onClick={() => setLocation("/guide")} data-testid="button-back-to-guide">
                <ArrowLeft className="h-4 w-4 mr-2" />
                Back to Guide
              </Button>
              <div>
                <h1 className="text-2xl font-bold">Printable Compliance Checklist</h1>
                <p className="text-muted-foreground">Print this page for your records</p>
              </div>
            </div>
            <Button onClick={handlePrint} data-testid="button-print-checklist">
              <Printer className="h-4 w-4 mr-2" />
              Print Checklist
            </Button>
          </div>
        </div>
      </div>

      {/* Printable Content */}
      <div className="container mx-auto px-4 py-8 max-w-4xl">
        {/* Header for Print */}
        <div className="text-center mb-8">
          <div className="flex items-center justify-center gap-2 mb-2">
            <Shield className="h-8 w-8 text-primary print:text-black" />
            <h1 className="text-3xl font-bold">PMA Compliance Checklist</h1>
          </div>
          <p className="text-lg text-muted-foreground">Forgotten Formula PMA Network</p>
          <p className="text-sm text-muted-foreground mt-1">
            Division Clinic Filing Requirements
          </p>
        </div>

        {/* Clinic Info Section */}
        <Card className="mb-6 print:shadow-none print:border">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-lg">
              <Building2 className="h-5 w-5" />
              Clinic Information
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <label className="text-muted-foreground">Clinic Name:</label>
                <div className="border-b border-dashed h-6 mt-1"></div>
              </div>
              <div>
                <label className="text-muted-foreground">State:</label>
                <div className="border-b border-dashed h-6 mt-1"></div>
              </div>
              <div>
                <label className="text-muted-foreground">Principal Officer:</label>
                <div className="border-b border-dashed h-6 mt-1"></div>
              </div>
              <div>
                <label className="text-muted-foreground">Date Completed:</label>
                <div className="border-b border-dashed h-6 mt-1"></div>
              </div>
              <div className="col-span-2">
                <label className="text-muted-foreground">EIN Number:</label>
                <div className="border-b border-dashed h-6 mt-1"></div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Pre-Filing Checklist */}
        <Card className="mb-6 print:shadow-none print:border">
          <CardHeader className="pb-2 bg-blue-50 dark:bg-blue-950/30 print:bg-gray-100">
            <CardTitle className="flex items-center gap-2 text-lg">
              <Clock className="h-5 w-5 text-blue-500 print:text-black" />
              Pre-Filing Preparation
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="space-y-3">
              {[
                "Confirm clinic address and contact information",
                "Identify Principal Officer (Trustee) for the PMA",
                "Gather officer contact details (phone, email)",
                "Decide on governance structure and meeting frequency",
                "Review FFPMA Handbook for network guidelines"
              ].map((item, idx) => (
                <div key={idx} className="flex items-start gap-3">
                  <div className="w-5 h-5 border-2 rounded flex-shrink-0 mt-0.5"></div>
                  <span className="text-sm">{item}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Filing Steps Checklist */}
        <Card className="mb-6 print:shadow-none print:border">
          <CardHeader className="pb-2 bg-green-50 dark:bg-green-950/30 print:bg-gray-100">
            <CardTitle className="flex items-center gap-2 text-lg">
              <CheckSquare className="h-5 w-5 text-green-500 print:text-black" />
              Filing Steps (Complete in Order)
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="space-y-4">
              {[
                { step: 1, title: "Portal Access", desc: "Access clinic portal at /portal, select your clinic" },
                { step: 2, title: "Clinic Info", desc: "Enter address, state, formation date, and purpose" },
                { step: 3, title: "Officer Info", desc: "Enter Principal Officer name, title, and contact info" },
                { step: 4, title: "Governance", desc: "Set membership requirements, meeting frequency, voting rights" },
                { step: 5, title: "Documents", desc: "Generate or upload Articles of Association and Bylaws" },
                { step: 6, title: "EIN Application", desc: "Apply for EIN at irs.gov (free, online, immediate)" },
                { step: 7, title: "Complete Filing", desc: "Enter EIN, mark documents as filed, get certificate" }
              ].map((item) => (
                <div key={item.step} className="flex items-start gap-3 border-b pb-3 last:border-0">
                  <div className="w-5 h-5 border-2 rounded flex-shrink-0 mt-0.5"></div>
                  <div>
                    <span className="font-medium">Step {item.step}: {item.title}</span>
                    <p className="text-sm text-muted-foreground">{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Documents to Keep on File */}
        <Card className="mb-6 print:shadow-none print:border">
          <CardHeader className="pb-2 bg-amber-50 dark:bg-amber-950/30 print:bg-gray-100">
            <CardTitle className="flex items-center gap-2 text-lg">
              <FileText className="h-5 w-5 text-amber-500 print:text-black" />
              Documents to Keep on File (In-House Manual)
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="space-y-3">
              {[
                "Articles of Association (signed original + 2 copies)",
                "Bylaws (signed original + 2 copies)",
                "EIN Confirmation Letter (CP 575)",
                "Compliance Certificate from filing portal",
                "Member Agreement template (for new members)",
                "Meeting Minutes template",
                "Annual meeting records",
                "Member roster with contact information",
                "FFPMA Network membership documentation"
              ].map((item, idx) => (
                <div key={idx} className="flex items-start gap-3">
                  <div className="w-5 h-5 border-2 rounded flex-shrink-0 mt-0.5"></div>
                  <span className="text-sm">{item}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Ongoing Compliance */}
        <Card className="mb-6 print:shadow-none print:border">
          <CardHeader className="pb-2 bg-purple-50 dark:bg-purple-950/30 print:bg-gray-100">
            <CardTitle className="flex items-center gap-2 text-lg">
              <Scale className="h-5 w-5 text-purple-500 print:text-black" />
              Ongoing Compliance Requirements
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="space-y-3">
              {[
                "Hold annual member meetings as specified in bylaws",
                "Record and file meeting minutes",
                "Update member roster as members join/leave",
                "File Form 1120 annually (if applicable)",
                "Review and update bylaws as needed",
                "Maintain constitutional protections documentation"
              ].map((item, idx) => (
                <div key={idx} className="flex items-start gap-3">
                  <div className="w-5 h-5 border-2 rounded flex-shrink-0 mt-0.5"></div>
                  <span className="text-sm">{item}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Important Reminders */}
        <Card className="mb-6 print:shadow-none print:border border-red-200 dark:border-red-900">
          <CardHeader className="pb-2 bg-red-50 dark:bg-red-950/30 print:bg-gray-100">
            <CardTitle className="flex items-center gap-2 text-lg text-red-600 dark:text-red-400 print:text-black">
              <AlertCircle className="h-5 w-5" />
              Important Reminders
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <ul className="space-y-2 text-sm">
              <li className="flex items-start gap-2">
                <CheckCircle className="h-4 w-4 text-red-500 mt-0.5 flex-shrink-0 print:text-black" />
                <span>Your clinic operates as a <strong>division of Forgotten Formula PMA</strong> - this provides constitutional protection</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle className="h-4 w-4 text-red-500 mt-0.5 flex-shrink-0 print:text-black" />
                <span>PMAs are protected under the <strong>1st and 14th Amendments</strong> of the U.S. Constitution</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle className="h-4 w-4 text-red-500 mt-0.5 flex-shrink-0 print:text-black" />
                <span>All members must sign a <strong>Member Agreement</strong> before receiving services</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle className="h-4 w-4 text-red-500 mt-0.5 flex-shrink-0 print:text-black" />
                <span>Keep all documents in a <strong>secure, accessible location</strong> at your clinic</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle className="h-4 w-4 text-red-500 mt-0.5 flex-shrink-0 print:text-black" />
                <span>The FFPMA network provides <strong>no-fee divisional structure</strong> - no filing fees are charged</span>
              </li>
            </ul>
          </CardContent>
        </Card>

        {/* Contact Information */}
        <Card className="mb-6 print:shadow-none print:border">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-lg">
              <Phone className="h-5 w-5" />
              Support & Contact
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="grid md:grid-cols-2 gap-4 text-sm">
              <div>
                <p className="font-medium">Forgotten Formula PMA Network</p>
                <p className="text-muted-foreground">Trustee: Michael Blake</p>
              </div>
              <div>
                <p className="font-medium">Online Resources</p>
                <p className="text-muted-foreground">AI Assistant & PMA Agent available 24/7</p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Signature Section */}
        <Card className="print:shadow-none print:border">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-lg">
              <Award className="h-5 w-5" />
              Filing Verification
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="grid md:grid-cols-2 gap-8">
              <div>
                <label className="text-sm text-muted-foreground">Principal Officer Signature:</label>
                <div className="border-b-2 h-12 mt-2"></div>
                <div className="flex justify-between mt-1">
                  <span className="text-xs text-muted-foreground">Signature</span>
                  <span className="text-xs text-muted-foreground">Date: ___/___/______</span>
                </div>
              </div>
              <div>
                <label className="text-sm text-muted-foreground">Admin Approval (FFPMA):</label>
                <div className="border-b-2 h-12 mt-2"></div>
                <div className="flex justify-between mt-1">
                  <span className="text-xs text-muted-foreground">Signature</span>
                  <span className="text-xs text-muted-foreground">Date: ___/___/______</span>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Footer */}
        <div className="text-center mt-8 text-sm text-muted-foreground">
          <p>This checklist is provided by the PMA Filing Manager system.</p>
          <p>Keep this document with your other PMA records.</p>
          <p className="mt-2 font-medium">Forgotten Formula PMA - Protecting Your Practice</p>
        </div>
      </div>
    </div>
  );
}

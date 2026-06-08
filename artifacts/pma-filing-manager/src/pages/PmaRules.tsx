import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link } from "wouter";
import { PageMeta } from "@/components/PageMeta";
import {
  Shield, Scale, DollarSign, FileText, Users, Lock,
  AlertTriangle, Ban, CheckCircle, Gavel, ArrowLeft,
  BookOpen, Building2, Landmark
} from "lucide-react";

export default function PmaRules() {
  return (
    <div className="min-h-screen bg-background">
      <PageMeta title="PMA Rules" description="Core rules and constitutional principles governing Private Membership Associations." />
      <div className="max-w-4xl mx-auto p-4 md:p-8 space-y-6">
        <div className="flex items-center gap-3 flex-wrap">
          <Link href="/">
            <Button variant="ghost" size="icon" data-testid="button-back-dashboard">
              <ArrowLeft />
            </Button>
          </Link>
          <div className="flex-1 min-w-0">
            <h1 className="text-2xl md:text-3xl font-bold text-foreground" data-testid="text-rules-title">
              PMA Rules & Governance
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              The Forgotten Formula PMA Network &mdash; Constitutional Law & Operating Rules
            </p>
          </div>
          <Badge variant="destructive" data-testid="badge-mandatory">
            <Gavel className="w-3 h-3 mr-1" />
            MANDATORY
          </Badge>
        </div>

        <Card data-testid="card-preamble">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Shield className="w-5 h-5 text-primary" />
              Preamble
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground leading-relaxed">
              The Forgotten Formula PMA (EIN: 93-4726660, Trustee: Michael Blake) is a Private Membership
              Association operating under the constitutional protections of the <strong>First Amendment</strong> (freedom
              of association) and the <strong>Fourteenth Amendment</strong> (due process, equal protection, right to contract)
              of the United States Constitution.
            </p>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Every divisional clinic PMA in this network operates as an independent affiliate under the Forgotten Formula PMA (Mother PMA).
              These rules are not suggestions. They are the governing law of this network. Every clinic, every member,
              every document, and every interaction within this app must follow these rules without exception.
            </p>
          </CardContent>
        </Card>

        <Card className="border-destructive/30" data-testid="card-rule-1">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <DollarSign className="w-5 h-5" />
              Rule 1: The $10.00 Membership Fee Is the Legal Gatekeeper
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-md bg-destructive/10 p-4 space-y-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-destructive mt-0.5 shrink-0" />
                <p className="text-sm font-semibold text-destructive">
                  The $10.00 membership fee is MANDATORY and NON-NEGOTIABLE for every single person.
                </p>
              </div>
            </div>
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>
                The $10.00 fee is NOT a service charge. It is NOT revenue collection. It is the <strong>legal instrument</strong> that
                transitions a person from the <strong>public domain</strong> into the <strong>private domain</strong> of the association.
                It is the exchange of capital that creates the private contractual member-to-member relationship.
              </p>
              <p>
                Without this fee paid AND a signed member contract, a person remains in the public domain. They have
                NO constitutional protections under the PMA. They are not a member. Period.
              </p>
            </div>
            <div className="space-y-2">
              <p className="text-sm font-semibold text-foreground flex items-center gap-2">
                <Ban className="w-4 h-4 text-destructive" />
                This fee CANNOT be waived for:
              </p>
              <ul className="text-sm text-muted-foreground space-y-1 ml-6 list-disc">
                <li>Family members</li>
                <li>Friends</li>
                <li>Employees or staff</li>
                <li>Trial visits or "first-timers"</li>
                <li>Anyone else, for any reason, ever</li>
              </ul>
            </div>
            <p className="text-sm text-muted-foreground italic">
              Reference: FFPMA Membership Contract &mdash; "I enclose the one time fee of $10 dollars, to become a member of the PMA."
            </p>
          </CardContent>
        </Card>

        <Card className="border-destructive/30" data-testid="card-rule-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="w-5 h-5" />
              Rule 2: Everyone Signs &mdash; No Exceptions
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-md bg-destructive/10 p-4 space-y-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-destructive mt-0.5 shrink-0" />
                <p className="text-sm font-semibold text-destructive">
                  EVERY person inside clinic walls MUST be a signed, dues-paying member.
                </p>
              </div>
            </div>
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>
                This means ALL of the following must have signed the member contract AND paid the $10.00 fee:
              </p>
              <ul className="space-y-1 ml-6 list-disc">
                <li>Doctors and practitioners</li>
                <li>Nurses and medical staff</li>
                <li>Administrative staff and receptionists</li>
                <li>Temporary workers and contractors</li>
                <li>Patients/clients receiving services</li>
              </ul>
              <p>
                An unsigned person inside the clinic creates a <strong>breach in the private domain</strong> and could
                expose the entire association to public jurisdiction. There are no "buddy passes," no "honorary memberships,"
                no temporary access.
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-destructive/30" data-testid="card-rule-3">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileText className="w-5 h-5" />
              Rule 3: Member Contracts Must Follow the FFPMA Standard
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>
                The Forgotten Formula PMA Membership Contract is the reference standard. All divisional clinic
                member contracts generated by this system must follow the same structure and include:
              </p>
              <ul className="space-y-2 ml-6 list-disc">
                <li>
                  <strong>Declaration of Purpose</strong> &mdash; Explicitly invoking First and Fourteenth Amendment rights,
                  freedom of association, right to contract, activities restricted to private domain
                </li>
                <li>
                  <strong>Memorandum of Understanding</strong> &mdash; Services as fellow member (not licensed provider),
                  no doctor-patient relationship, only member-to-member Association relationship, voluntary change
                  from public to private status
                </li>
                <li>
                  <strong>Reference to Mother PMA</strong> &mdash; Must reference The Forgotten Formula PMA as the
                  Mother PMA with Michael Blake as Trustee
                </li>
                <li>
                  <strong>$10.00 Fee Statement</strong> &mdash; The contract MUST state the $10.00 fee as required
                  consideration for membership. No optional language. No waiver provisions.
                </li>
                <li>
                  <strong>HIPAA Waiver</strong> &mdash; Member waives HIPAA privacy rights for internal Association records
                </li>
                <li>
                  <strong>Private Domain Declaration</strong> &mdash; Outside jurisdiction of Federal/State agencies for
                  internal matters. Complaints settled by Association Committee.
                </li>
                <li>
                  <strong>Signature Blocks</strong> &mdash; Member name, signature, date, contact information
                </li>
              </ul>
            </div>
            <div className="rounded-md bg-muted p-4">
              <p className="text-sm text-muted-foreground italic">
                Note: Divisional contracts are NOT exact copies of the parent contract. Each clinic maintains its own
                governance. But they MUST reference The Forgotten Formula PMA as the mother PMA and follow the
                same constitutional framework and fee requirements.
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-destructive/30" data-testid="card-rule-4">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Scale className="w-5 h-5" />
              Rule 4: Constitutional Authority &mdash; Not State Regulation
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>
                This network operates under <strong>federal constitutional protections</strong>, not state regulatory frameworks.
                The First Amendment guarantees freedom of association. The Fourteenth Amendment guarantees due process,
                equal protection, and the right to contract.
              </p>
              <p>
                Every document generated by this system &mdash; Articles of Association, Bylaws, Member Contracts,
                Network Agreements &mdash; MUST explicitly invoke these constitutional protections.
              </p>
            </div>
            <div className="rounded-md bg-primary/10 p-4 space-y-2">
              <p className="text-sm font-semibold text-primary flex items-center gap-2">
                <Lock className="w-4 h-4" />
                Private Domain Declaration
              </p>
              <p className="text-sm text-muted-foreground">
                "This association operates outside the jurisdiction of federal and state regulatory agencies for
                internal matters between consenting members. Public inspectors do not have authority over private
                association activities."
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-destructive/30" data-testid="card-rule-5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Landmark className="w-5 h-5" />
              Rule 5: Network Affiliation Agreement Is the Connection
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-md bg-blue-50 dark:bg-blue-950/30 p-4 space-y-2">
              <div className="flex items-start gap-2">
                <FileText className="w-4 h-4 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" />
                <p className="text-sm font-semibold text-blue-900 dark:text-blue-100">
                  The Network Affiliation Agreement (FFPMA-NAA-1.0) is the ONLY legal instrument connecting each clinic PMA to the Forgotten Formula PMA network.
                </p>
              </div>
            </div>
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>
                This agreement establishes each clinic's affiliation with the Mother PMA network and extends
                constitutional protections under the First and Fourteenth Amendments.
              </p>
              <p>
                Form 8832 is a <strong>separate, independent filing</strong> that each clinic submits to the IRS with
                their <strong>own EIN</strong> to transition from non-profit EIN status to for-profit association at 21% flat rate. It is NOT a Forgotten Formula PMA
                document — it belongs to the clinic.
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-destructive/30" data-testid="card-rule-6">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <BookOpen className="w-5 h-5" />
              Rule 6: Must-Have Paperwork
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>
                Every divisional PMA MUST have ALL of the following to be compliant. No clinic is considered
                operational without these:
              </p>
            </div>
            <div className="space-y-2">
              {[
                { num: "1", title: "Articles of Association", desc: "Must explicitly invoke 1st and 14th Amendment protections. Must reference the Mother PMA." },
                { num: "2", title: "Bylaws", desc: "The governing rules of the clinic PMA. Enforces private domain, membership requirements, and governance." },
                { num: "3", title: "Member Contract + $10.00 Paid", desc: "Every person signs. Every person pays. The contract and fee together create the private relationship." },
                { num: "4", title: "IRS CP 575 Letter", desc: "The ACTUAL letter from the IRS confirming the EIN. Not a screenshot, not a printout \u2014 the real letter." },
                { num: "5", title: "Form 8832 (Entity Classification Election)", desc: "Filed with the clinic's own EIN to transition from non-profit EIN status to a for-profit unincorporated private association taxable at 21% flat corporate rate. Each clinic files independently — the Mother PMA is never exposed to the IRS." },
              ].map((item) => (
                <div key={item.num} className="flex items-start gap-3 p-3 rounded-md bg-muted/50">
                  <Badge variant="outline" className="shrink-0 mt-0.5">{item.num}</Badge>
                  <div>
                    <p className="text-sm font-semibold text-foreground">{item.title}</p>
                    <p className="text-sm text-muted-foreground">{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="border-destructive/30" data-testid="card-rule-7">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="w-5 h-5" />
              Rule 7: Divisional PMA Governance
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>
                Each divisional clinic PMA maintains its own internal governance. The Mother PMA (Forgotten Formula PMA)
                provides the constitutional framework and network protection, but each clinic is responsible for:
              </p>
              <ul className="space-y-1 ml-6 list-disc">
                <li>Maintaining their own officers (Trustee, Secretary, Treasurer)</li>
                <li>Holding their own member meetings</li>
                <li>Collecting the $10.00 membership fee from every person</li>
                <li>Keeping signed member contracts on file</li>
                <li>Enforcing the everyone-signs policy within their clinic</li>
                <li>Filing their own EIN, Form 8832 (with their own EIN), and Form 1120</li>
                <li>Operating within the private domain and upholding constitutional protections</li>
              </ul>
              <p>
                The Mother PMA does not run your clinic. You run your clinic. But you run it within the framework of
                PMA law, 1st and 14th Amendment protections, and the rules of this network.
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-destructive/30" data-testid="card-rule-8">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Lock className="w-5 h-5" />
              Rule 8: Mother PMA Intellectual Property Protection
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-md bg-destructive/10 p-4 space-y-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-destructive mt-0.5 shrink-0" />
                <p className="text-sm font-semibold text-destructive">
                  The Forgotten Formula PMA Articles of Association are proprietary intellectual property and MUST NOT be shared, copied, or distributed.
                </p>
              </div>
            </div>
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>
                The Mother FFPMA Articles of Association serve as the <strong>internal reference template</strong> for
                generating each divisional clinic's own customized documents. They are never shown to portal users
                or output verbatim.
              </p>
              <p>
                Each clinic receives its own <strong>unique Articles of Association</strong> that follow the same 9-article
                structure and constitutional framework, but are customized to that clinic's specific type, services,
                modalities, and location.
              </p>
              <ul className="space-y-1 ml-6 list-disc">
                <li>Mother FFPMA Articles are embedded in the AI system only as a reference template</li>
                <li>Divisional Articles are generated fresh for each clinic based on their profile</li>
                <li>No user ever sees or receives the Mother PMA's founding documents</li>
                <li>The 9-article structure (Declaration of Purpose through Construction & Interpretation) is the standard all clinics follow</li>
              </ul>
            </div>
          </CardContent>
        </Card>

        <Card data-testid="card-enforcement">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Gavel className="w-5 h-5 text-destructive" />
              Enforcement
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              This application enforces these rules at every level:
            </p>
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li className="flex items-start gap-2">
                <CheckCircle className="w-4 h-4 text-green-600 dark:text-green-400 mt-0.5 shrink-0" />
                <span>AI document generation follows PMA law and the FFPMA contract standard &mdash; no corporate language, no waivers, no exceptions</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle className="w-4 h-4 text-green-600 dark:text-green-400 mt-0.5 shrink-0" />
                <span>Form 8832 guidance instructs clinics to file with their own EIN for corporate tax classification</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle className="w-4 h-4 text-green-600 dark:text-green-400 mt-0.5 shrink-0" />
                <span>Member Active status is blocked if fee is unpaid or contract is unsigned</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle className="w-4 h-4 text-green-600 dark:text-green-400 mt-0.5 shrink-0" />
                <span>All generated documents explicitly invoke 1st and 14th Amendment protections</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle className="w-4 h-4 text-green-600 dark:text-green-400 mt-0.5 shrink-0" />
                <span>The $10.00 fee is stated as mandatory in every contract &mdash; never optional, never waivable</span>
              </li>
            </ul>
          </CardContent>
        </Card>

        <div className="text-center py-4">
          <p className="text-xs text-muted-foreground">
            The Forgotten Formula PMA &mdash; EIN: 93-4726660 &mdash; Trustee: Michael Blake
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            6904 Edgefield Dr., Denton, TX 76210
          </p>
        </div>
      </div>
    </div>
  );
}

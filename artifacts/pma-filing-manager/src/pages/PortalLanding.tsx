import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { PageMeta } from "@/components/PageMeta";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { setPortalToken, hasPortalToken, setPortalInvite, getPortalInvite } from "@/lib/portalToken";
import { 
  Building2, Users, Shield, ArrowRight, FileText, 
  CheckCircle, Network, Heart, Stethoscope, Search,
  Plus, Loader2
} from "lucide-react";
import type { Pma } from "@shared/schema";
import { SusanContact } from "@/components/SusanContact";

const US_STATES = [
  "Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut",
  "Delaware", "Florida", "Georgia", "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa",
  "Kansas", "Kentucky", "Louisiana", "Maine", "Maryland", "Massachusetts", "Michigan",
  "Minnesota", "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire",
  "New Jersey", "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio",
  "Oklahoma", "Oregon", "Pennsylvania", "Rhode Island", "South Carolina", "South Dakota",
  "Tennessee", "Texas", "Utah", "Vermont", "Virginia", "Washington", "West Virginia",
  "Wisconsin", "Wyoming"
];

export default function PortalLanding() {
  const [, setLocation] = useLocation();
  const [searchTerm, setSearchTerm] = useState("");
  const [showRegistration, setShowRegistration] = useState(false);
  const { toast } = useToast();

  const [regForm, setRegForm] = useState({
    clinicName: "",
    state: "",
    city: "",
    officerName: "",
    officerEmail: "",
    officerTitle: "Trustee",
    isExistingPma: false,
    inviteCode: "",
  });

  const { data: clinics = [], isLoading } = useQuery<Pick<Pma, 'id' | 'name' | 'state' | 'city' | 'parentId'>[]>({
    queryKey: ["/api/portal/clinics"],
  });

  const filteredClinics = clinics.filter(pma => 
    pma.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const handleClinicClick = (pmaId: number) => {
    if (!hasPortalToken(pmaId)) {
      toast({
        title: "Portal Access Required",
        description: "Please register or re-register your clinic below to access the portal.",
        variant: "destructive",
      });
      return;
    }
    setLocation(`/portal/${pmaId}`);
  };

  const handleProceed = () => {
    if (filteredClinics.length > 0) {
      const targetId = filteredClinics[0].id;
      if (!hasPortalToken(targetId)) {
        toast({
          title: "Portal Access Required",
          description: "Please register or re-register your clinic below to access the portal.",
          variant: "destructive",
        });
        return;
      }
      setLocation(`/portal/${targetId}`);
    }
  };

  const registerMutation = useMutation({
    mutationFn: async (data: typeof regForm) => {
      const res = await apiRequest("POST", "/api/portal/register-clinic", data);
      return res.json();
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["/api/portal/clinics"] });
      const newPmaId = result?.pma?.id ?? result?.pmaId;
      const newToken = result?.portalToken ?? result?.token;
      if (newPmaId && newToken) {
        setPortalToken(newPmaId, newToken);
      }
      if (newPmaId && result?.invite) {
        setPortalInvite(newPmaId, result.invite);
      }
      if (result.alreadyExists) {
        toast({ title: "Clinic Found", description: "Your clinic is already registered. Opening your portal now." });
      } else {
        toast({ title: "Clinic Registered", description: "Your divisional PMA has been created. Opening your filing portal now." });
      }
      if (newPmaId) {
        const inviteParam = result?.invite ? `?invite=${encodeURIComponent(result.invite)}` : "";
        setLocation(`/portal/${newPmaId}${inviteParam}`);
      }
    },
    onError: (err: any) => {
      const msg = err.message || "Failed to register clinic";
      if (msg.startsWith("429")) {
        toast({
          title: "Too Many Attempts",
          description: "You've registered several clinics in a short window. Please wait an hour and try again, or contact support if you need help.",
          variant: "destructive",
        });
      } else if (msg.includes("officer email")) {
        toast({ title: "Email Verification Required", description: "This clinic is already registered. Please enter the officer email on file and try again.", variant: "destructive" });
      } else {
        toast({ title: "Registration Error", description: msg, variant: "destructive" });
      }
    },
  });

  const handleRegister = () => {
    if (!regForm.clinicName.trim() || !regForm.state) {
      toast({ title: "Missing Information", description: "Please enter your clinic name and select a state.", variant: "destructive" });
      return;
    }
    if (!regForm.officerEmail.trim() || !regForm.officerEmail.includes("@")) {
      toast({ title: "Email Required", description: "Please enter a valid officer email address for portal access.", variant: "destructive" });
      return;
    }
    if (!regForm.inviteCode.trim()) {
      toast({ title: "Invite Code Required", description: "Please enter the invite code provided by your network administrator.", variant: "destructive" });
      return;
    }
    registerMutation.mutate(regForm);
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-background to-muted/30">
      <PageMeta title="Clinic Portal" description="Access your clinic's PMA filing portal or register a new clinic." />
      <div className="container mx-auto px-4 py-12">
        <div className="text-center mb-12">
          <div className="flex justify-center mb-6">
            <div className="p-4 rounded-full bg-primary/10">
              <Shield className="h-16 w-16 text-primary" />
            </div>
          </div>
          <h1 className="text-4xl font-bold mb-4" data-testid="text-portal-title">
            Forgotten Formula PMA Network
          </h1>
          <p className="text-xl text-muted-foreground max-w-2xl mx-auto mb-6">
            Welcome to the Private Membership Association Filing Portal
          </p>
          <Badge variant="secondary" className="text-sm px-4 py-2">
            Powered by Constitutional Protection
          </Badge>
        </div>

        <Card className="max-w-3xl mx-auto mb-8 border-primary/20 bg-primary/5">
          <CardHeader>
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-full bg-primary/10">
                <Users className="h-6 w-6 text-primary" />
              </div>
              <div>
                <CardTitle className="text-lg">A Message from the Trustee</CardTitle>
                <CardDescription>Michael Blake, Trustee of Forgotten Formula PMA</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground leading-relaxed">
              To eliminate confusion and streamline your compliance journey, I have taken the liberty of 
              preparing your divisional PMA structure at <strong>no fee</strong>. Your clinic operates as 
              a protected division of the Forgotten Formula PMA network, giving you the benefits of 
              constitutional protection while maintaining ownership of your practice.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Badge variant="outline" className="bg-background">
                <CheckCircle className="h-3 w-3 mr-1 text-green-500" />
                No Filing Fees
              </Badge>
              <Badge variant="outline" className="bg-background">
                <Shield className="h-3 w-3 mr-1 text-primary" />
                Constitutional Protection
              </Badge>
              <Badge variant="outline" className="bg-background">
                <Network className="h-3 w-3 mr-1 text-blue-500" />
                Network Benefits
              </Badge>
            </div>
          </CardContent>
        </Card>

        <div className="grid md:grid-cols-3 gap-6 max-w-4xl mx-auto mb-12">
          <Card className="text-center">
            <CardContent className="pt-6">
              <div className="p-3 rounded-full bg-blue-500/10 w-fit mx-auto mb-4">
                <Stethoscope className="h-8 w-8 text-blue-500" />
              </div>
              <h3 className="font-semibold mb-2">Own Your Division</h3>
              <p className="text-sm text-muted-foreground">
                Maintain complete ownership and control of your clinic while operating under PMA protection
              </p>
            </CardContent>
          </Card>
          <Card className="text-center">
            <CardContent className="pt-6">
              <div className="p-3 rounded-full bg-green-500/10 w-fit mx-auto mb-4">
                <Network className="h-8 w-8 text-green-500" />
              </div>
              <h3 className="font-semibold mb-2">Part of Something Greater</h3>
              <p className="text-sm text-muted-foreground">
                Join a network of doctors, clinics, and healers all connected with PMA structure
              </p>
            </CardContent>
          </Card>
          <Card className="text-center">
            <CardContent className="pt-6">
              <div className="p-3 rounded-full bg-purple-500/10 w-fit mx-auto mb-4">
                <Heart className="h-8 w-8 text-purple-500" />
              </div>
              <h3 className="font-semibold mb-2">Automated Filing</h3>
              <p className="text-sm text-muted-foreground">
                We take the headache away with AI-powered document generation and guided filing
              </p>
            </CardContent>
          </Card>
        </div>

        <Card className="max-w-2xl mx-auto">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5" />
              Access Your Clinic Portal
            </CardTitle>
            <CardDescription>
              Search for your clinic below, or register your clinic to get started
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-2">
              <label className="text-sm font-medium">Search Your Clinic</label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Type your clinic name..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="pl-10"
                    data-testid="input-clinic-search"
                  />
                </div>
                <Button 
                  onClick={handleProceed}
                  disabled={filteredClinics.length === 0}
                  data-testid="button-proceed-to-portal"
                >
                  <FileText className="h-4 w-4 mr-2" />
                  Proceed
                  <ArrowRight className="h-4 w-4 ml-2" />
                </Button>
              </div>
              {searchTerm && filteredClinics.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  Will open: {filteredClinics[0].name}
                </p>
              )}
            </div>

            <div className="border rounded-md max-h-64 overflow-y-auto">
              {isLoading ? (
                <div className="p-4 text-center text-muted-foreground">Loading clinics...</div>
              ) : filteredClinics.length === 0 ? (
                <div className="p-4 text-center text-muted-foreground">
                  {searchTerm ? "No matching clinics found" : "No clinics available"}
                </div>
              ) : (
                <div className="divide-y">
                  {filteredClinics.map((pma) => (
                    <button
                      key={pma.id}
                      onClick={() => handleClinicClick(pma.id)}
                      data-testid={`button-clinic-${pma.id}`}
                      className="w-full flex items-center justify-between px-4 py-3 hover-elevate text-left transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <Building2 className="h-4 w-4 text-muted-foreground" />
                        <span className="font-medium">{pma.name}</span>
                      </div>
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <span>Open Portal</span>
                        <ArrowRight className="h-4 w-4" />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-card px-2 text-muted-foreground">
                  Or
                </span>
              </div>
            </div>

            {!showRegistration ? (
              <Button 
                onClick={() => setShowRegistration(true)} 
                variant="outline"
                className="w-full"
                size="lg"
                data-testid="button-show-registration"
              >
                <Plus className="h-4 w-4 mr-2" />
                Register Your Clinic
              </Button>
            ) : (
              <Card className="border-primary/20">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base flex items-center gap-2">
                    <Plus className="h-4 w-4" />
                    Register Your Clinic
                  </CardTitle>
                  <CardDescription>
                    Enter your clinic details to create your divisional PMA and start the filing process
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="regClinicName">Clinic / Practice Name *</Label>
                    <Input
                      id="regClinicName"
                      placeholder="e.g. Wellness Center of Austin"
                      value={regForm.clinicName}
                      onChange={(e) => setRegForm(prev => ({ ...prev, clinicName: e.target.value }))}
                      data-testid="input-reg-clinic-name"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>State *</Label>
                      <Select
                        value={regForm.state}
                        onValueChange={(v) => setRegForm(prev => ({ ...prev, state: v }))}
                      >
                        <SelectTrigger data-testid="select-reg-state">
                          <SelectValue placeholder="Select state" />
                        </SelectTrigger>
                        <SelectContent>
                          {US_STATES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="regCity">City</Label>
                      <Input
                        id="regCity"
                        placeholder="e.g. Austin"
                        value={regForm.city}
                        onChange={(e) => setRegForm(prev => ({ ...prev, city: e.target.value }))}
                        data-testid="input-reg-city"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="regOfficerEmail">Officer Email <span className="text-muted-foreground text-xs">(required for portal access)</span></Label>
                    <Input
                      id="regOfficerEmail"
                      type="email"
                      placeholder="e.g. jane@clinic.com"
                      value={regForm.officerEmail}
                      onChange={(e) => setRegForm(prev => ({ ...prev, officerEmail: e.target.value }))}
                      data-testid="input-reg-officer-email"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="regOfficerName">Your Name (Principal Officer)</Label>
                      <Input
                        id="regOfficerName"
                        placeholder="e.g. Dr. Jane Smith"
                        value={regForm.officerName}
                        onChange={(e) => setRegForm(prev => ({ ...prev, officerName: e.target.value }))}
                        data-testid="input-reg-officer-name"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="regOfficerTitle">Your Title</Label>
                      <Select
                        value={regForm.officerTitle}
                        onValueChange={(v) => setRegForm(prev => ({ ...prev, officerTitle: v }))}
                      >
                        <SelectTrigger data-testid="select-reg-officer-title">
                          <SelectValue placeholder="Select title" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Trustee">Trustee</SelectItem>
                          <SelectItem value="Medical Director">Medical Director</SelectItem>
                          <SelectItem value="Owner">Owner</SelectItem>
                          <SelectItem value="Managing Member">Managing Member</SelectItem>
                          <SelectItem value="Director">Director</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="regInviteCode">Invite Code <span className="text-muted-foreground text-xs">(provided by your network administrator)</span></Label>
                    <Input
                      id="regInviteCode"
                      placeholder="Enter your invite code"
                      value={regForm.inviteCode}
                      onChange={(e) => setRegForm(prev => ({ ...prev, inviteCode: e.target.value }))}
                      data-testid="input-reg-invite-code"
                    />
                  </div>

                  <div className="flex items-center gap-3 p-3 border rounded-md">
                    <input
                      type="checkbox"
                      id="isExistingPma"
                      checked={regForm.isExistingPma}
                      onChange={(e) => setRegForm(prev => ({ ...prev, isExistingPma: e.target.checked }))}
                      className="h-4 w-4"
                      data-testid="checkbox-existing-pma"
                    />
                    <Label htmlFor="isExistingPma" className="text-sm cursor-pointer">
                      My clinic already has an existing PMA (streamlined 3-step registration)
                    </Label>
                  </div>

                  <div className="flex gap-2">
                    <Button
                      onClick={handleRegister}
                      disabled={registerMutation.isPending || !regForm.clinicName.trim() || !regForm.state}
                      className="flex-1"
                      data-testid="button-register-clinic"
                    >
                      {registerMutation.isPending ? (
                        <>
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                          Registering...
                        </>
                      ) : (
                        <>
                          <CheckCircle className="h-4 w-4 mr-2" />
                          Register & Start Filing
                        </>
                      )}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => setShowRegistration(false)}
                      data-testid="button-cancel-registration"
                    >
                      Cancel
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            <p className="text-xs text-center text-muted-foreground">
              Don't see your clinic? Click "Register Your Clinic" above to create your divisional PMA.
            </p>
          </CardContent>
        </Card>

        <div className="max-w-2xl mx-auto mt-8">
          <SusanContact />
        </div>

        <div className="text-center mt-8 text-sm text-muted-foreground">
          <p>
            Forgotten Formula PMA - A Private Membership Association
          </p>
          <p className="mt-1">
            Operating under the protection of the First and Fourteenth Amendments
          </p>
        </div>
      </div>
    </div>
  );
}

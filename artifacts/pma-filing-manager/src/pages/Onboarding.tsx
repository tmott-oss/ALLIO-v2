import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { PageMeta } from "@/components/PageMeta";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Plus, Trash2, UserPlus, Building2, CheckCircle, Users, Loader2 } from "lucide-react";
import type { Pma, PmaMember } from "@shared/schema";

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

interface MemberInput {
  name: string;
  email: string;
  phone: string;
  practiceType: string;
  role: string;
}

export default function Onboarding() {
  const { toast } = useToast();
  const [clinicName, setClinicName] = useState("");
  const [state, setState] = useState("Texas");
  const [city, setCity] = useState("");
  const [members, setMembers] = useState<MemberInput[]>([
    { name: "", email: "", phone: "", practiceType: "DC", role: "Member" }
  ]);
  const [onboardedBy, setOnboardedBy] = useState("Blake");

  const { data: pmas = [], isLoading: pmasLoading } = useQuery<Pma[]>({
    queryKey: ["/api/pmas"],
  });

  const { data: allMembers = [], isLoading: membersLoading } = useQuery<PmaMember[]>({
    queryKey: ["/api/members"],
  });

  // Find the parent PMA (Forgotten Formula PMA) and get its children
  const parentPma = pmas.find(p => p.name === "Forgotten Formula PMA" && !p.parentId);
  const divisionalPmas = parentPma ? pmas.filter(p => p.parentId === parentPma.id) : [];

  const onboardMutation = useMutation({
    mutationFn: async (data: {
      clinicName: string;
      state: string;
      city: string;
      members: MemberInput[];
      onboardedBy: string;
    }) => {
      const response = await apiRequest("POST", "/api/onboarding/clinic", data);
      return response.json();
    },
    onSuccess: (data) => {
      toast({
        title: "Clinic Onboarded Successfully",
        description: data.message,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/pmas"] });
      queryClient.invalidateQueries({ queryKey: ["/api/members"] });
      setClinicName("");
      setCity("");
      setMembers([{ name: "", email: "", phone: "", practiceType: "DC", role: "Member" }]);
    },
    onError: () => {
      toast({
        title: "Onboarding Failed",
        description: "There was an error creating the clinic PMA",
        variant: "destructive",
      });
    },
  });

  const addMember = () => {
    setMembers([...members, { name: "", email: "", phone: "", practiceType: "DC", role: "Member" }]);
  };

  const removeMember = (index: number) => {
    if (members.length > 1) {
      setMembers(members.filter((_, i) => i !== index));
    }
  };

  const updateMember = (index: number, field: keyof MemberInput, value: string) => {
    const updated = [...members];
    updated[index][field] = value;
    setMembers(updated);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!clinicName || !state || members.some(m => !m.name)) {
      toast({
        title: "Missing Information",
        description: "Please provide clinic name, state, and at least one member name",
        variant: "destructive",
      });
      return;
    }
    onboardMutation.mutate({ clinicName, state, city, members, onboardedBy });
  };

  const sharePercentage = (100 / members.length).toFixed(1);

  if (pmasLoading || membersLoading) {
    return (
      <div className="container mx-auto p-6 flex items-center justify-center min-h-[50vh]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="container mx-auto p-6 space-y-6">
      <PageMeta title="Clinic Onboarding" description="Onboard new clinics into the PMA network with automated setup." />
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Clinic Onboarding</h1>
          <p className="text-muted-foreground mt-1">
            Add new doctors and wellness clinics to Forgotten Formula PMA
          </p>
        </div>
        <div className="flex gap-4">
          <Badge variant="outline" className="text-lg py-2 px-4">
            <Building2 className="w-4 h-4 mr-2" />
            {divisionalPmas.length} Clinics
          </Badge>
          <Badge variant="outline" className="text-lg py-2 px-4">
            <Users className="w-4 h-4 mr-2" />
            {allMembers.length} Members
          </Badge>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserPlus className="w-5 h-5" />
              New Clinic Onboarding
            </CardTitle>
            <CardDescription>
              Create a new divisional PMA under Forgotten Formula with automatic share distribution
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="clinicName">Clinic Name (Filing Name)</Label>
                    <Input
                      id="clinicName"
                      data-testid="input-clinic-name"
                      value={clinicName}
                      onChange={(e) => setClinicName(e.target.value)}
                      placeholder="e.g., Well Within Chiropractic"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="onboardedBy">Onboarded By</Label>
                    <Input
                      id="onboardedBy"
                      data-testid="input-onboarded-by"
                      value={onboardedBy}
                      onChange={(e) => setOnboardedBy(e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="state">State</Label>
                    <Select value={state} onValueChange={setState}>
                      <SelectTrigger data-testid="select-state">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {US_STATES.map((s) => (
                          <SelectItem key={s} value={s}>{s}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="city">City</Label>
                    <Input
                      id="city"
                      data-testid="input-city"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="e.g., Frisco"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <Label className="text-base font-semibold">Members / Doctors</Label>
                  <Badge>
                    {members.length} member{members.length !== 1 ? "s" : ""} @ {sharePercentage}% each
                  </Badge>
                </div>

                {members.map((member, index) => (
                  <Card key={index} className="p-4">
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="font-medium">Member {index + 1}</span>
                        {members.length > 1 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => removeMember(index)}
                            data-testid={`button-remove-member-${index}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label>Full Name *</Label>
                          <Input
                            value={member.name}
                            onChange={(e) => updateMember(index, "name", e.target.value)}
                            placeholder="Dr. John Smith"
                            data-testid={`input-member-name-${index}`}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Practice Type</Label>
                          <Select
                            value={member.practiceType}
                            onValueChange={(v) => updateMember(index, "practiceType", v)}
                          >
                            <SelectTrigger data-testid={`select-practice-type-${index}`}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="DC">DC (Chiropractor)</SelectItem>
                              <SelectItem value="MD">MD (Medical Doctor)</SelectItem>
                              <SelectItem value="DO">DO (Osteopathic)</SelectItem>
                              <SelectItem value="ND">ND (Naturopathic)</SelectItem>
                              <SelectItem value="RN">R.N. (Nurse)</SelectItem>
                              <SelectItem value="NP">NP (Nurse Practitioner)</SelectItem>
                              <SelectItem value="PA">PA (Physician Assistant)</SelectItem>
                              <SelectItem value="Other">Other</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <Label>Email</Label>
                          <Input
                            type="email"
                            value={member.email}
                            onChange={(e) => updateMember(index, "email", e.target.value)}
                            placeholder="doctor@clinic.com"
                            data-testid={`input-member-email-${index}`}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label>Phone</Label>
                          <Input
                            value={member.phone}
                            onChange={(e) => updateMember(index, "phone", e.target.value)}
                            placeholder="(555) 123-4567"
                            data-testid={`input-member-phone-${index}`}
                          />
                        </div>
                      </div>
                    </div>
                  </Card>
                ))}

                <Button
                  type="button"
                  variant="outline"
                  onClick={addMember}
                  className="w-full"
                  data-testid="button-add-member"
                >
                  <Plus className="w-4 h-4 mr-2" />
                  Add Another Member
                </Button>
              </div>

              <Button
                type="submit"
                className="w-full"
                disabled={onboardMutation.isPending}
                data-testid="button-submit-onboarding"
              >
                {onboardMutation.isPending ? (
                  "Creating Clinic PMA..."
                ) : (
                  <>
                    <CheckCircle className="w-4 h-4 mr-2" />
                    Onboard Clinic ({members.length} member{members.length !== 1 ? "s" : ""} @ {sharePercentage}% each)
                  </>
                )}
              </Button>
            </form>
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Recent Onboarded Clinics</CardTitle>
              <CardDescription>
                Latest divisional PMAs under Forgotten Formula
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-3 max-h-96 overflow-y-auto">
                {divisionalPmas.slice(0, 15).map((pma) => {
                  const pmaMembers = allMembers.filter(m => m.pmaId === pma.id);
                  return (
                    <div
                      key={pma.id}
                      className="flex items-center justify-between p-3 border rounded-lg"
                    >
                      <div>
                        <p className="font-medium">{pma.name}</p>
                        <p className="text-sm text-muted-foreground">
                          {pma.city ? `${pma.city}, ` : ""}{pma.state}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="secondary">
                          {pmaMembers.length} member{pmaMembers.length !== 1 ? "s" : ""}
                        </Badge>
                        <Badge variant="outline">{pma.status}</Badge>
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Onboarding Summary</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-4">
                <div className="text-center p-4 bg-muted rounded-lg">
                  <p className="text-3xl font-bold">{divisionalPmas.length}</p>
                  <p className="text-sm text-muted-foreground">Divisional Clinics</p>
                </div>
                <div className="text-center p-4 bg-muted rounded-lg">
                  <p className="text-3xl font-bold">{allMembers.length}</p>
                  <p className="text-sm text-muted-foreground">Total Members</p>
                </div>
                <div className="text-center p-4 bg-muted rounded-lg">
                  <p className="text-3xl font-bold">
                    {new Set(divisionalPmas.map(p => p.state)).size}
                  </p>
                  <p className="text-sm text-muted-foreground">States Covered</p>
                </div>
                <div className="text-center p-4 bg-muted rounded-lg">
                  <p className="text-3xl font-bold">
                    {divisionalPmas.filter(p => p.status === "draft").length}
                  </p>
                  <p className="text-sm text-muted-foreground">Pending Filing</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocation, Link } from "wouter";
import { PageMeta } from "@/components/PageMeta";
import { Building2, ArrowLeft, Loader2, ChevronDown } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { Pma, InsertPma } from "@shared/schema";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";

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

const formSchema = z.object({
  name: z.string().min(1, "Name is required").max(200, "Name is too long"),
  state: z.string().min(1, "State is required"),
  city: z.string().optional(),
  parentId: z.number().nullable().optional(),
  entityType: z.string().default("Unincorporated Association"),
});

type FormData = z.infer<typeof formSchema>;

export default function NewPma() {
  const [, navigate] = useLocation();
  const { toast } = useToast();

  const { data: pmas = [], isLoading: pmasLoading } = useQuery<Pma[]>({
    queryKey: ["/api/pmas"],
  });

  const parentPmas = pmas.filter((p) => !p.parentId);

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: "",
      state: "",
      city: "",
      parentId: null,
      entityType: "Unincorporated Association",
    },
  });

  const createMutation = useMutation({
    mutationFn: async (data: FormData) => {
      const payload: InsertPma = {
        name: data.name,
        state: data.state,
        city: data.city || null,
        parentId: data.parentId || null,
        entityType: data.entityType,
        status: "draft",
      };
      const response = await apiRequest("POST", "/api/pmas", payload);
      return response.json();
    },
    onSuccess: (data: Pma) => {
      queryClient.invalidateQueries({ queryKey: ["/api/pmas"] });
      toast({
        title: "PMA Created",
        description: `${form.getValues("name")} has been created successfully.`,
      });
      navigate(`/pma/${data.id}`);
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to create PMA. Please try again.",
        variant: "destructive",
      });
    },
  });

  const onSubmit = (data: FormData) => {
    createMutation.mutate(data);
  };

  if (pmasLoading) {
    return (
      <div className="p-6 flex items-center justify-center min-h-[50vh]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="p-6 max-w-2xl mx-auto">
      <PageMeta title="New Divisional PMA" description="Create a new divisional PMA clinic under the Forgotten Formula PMA network." />
      <div className="flex items-center gap-4 mb-6">
        <Link href="/">
          <Button variant="ghost" size="icon" data-testid="button-back">
            <ArrowLeft className="h-4 w-4" />
          </Button>
        </Link>
        <div>
          <h1 className="text-2xl font-bold">Create New PMA</h1>
          <p className="text-muted-foreground">
            Set up a new Private Membership Association
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
              <Building2 className="h-5 w-5 text-primary" />
            </div>
            PMA Details
          </CardTitle>
          <CardDescription>
            Enter the basic information for your new Private Membership Association.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>PMA Name</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="e.g., Forgotten Formula Clinic - Austin"
                        {...field}
                        data-testid="input-pma-name"
                      />
                    </FormControl>
                    <FormDescription>
                      The legal name of your Private Membership Association
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="parentId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Parent PMA (Optional)</FormLabel>
                    <FormControl>
                      <div className="relative">
                        <select
                          className="flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 appearance-none cursor-pointer"
                          value={field.value?.toString() || "none"}
                          onChange={(e) => {
                            const val = e.target.value;
                            field.onChange(val === "none" ? null : parseInt(val));
                          }}
                          data-testid="select-parent-pma"
                        >
                          <option value="none">No parent (Create as parent PMA)</option>
                          {parentPmas.map((pma) => (
                            <option key={pma.id} value={pma.id.toString()}>
                              {pma.name}
                            </option>
                          ))}
                        </select>
                        <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 opacity-50 pointer-events-none" />
                      </div>
                    </FormControl>
                    <FormDescription>
                      Select a parent PMA to create this as a divisional clinic office
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="state"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>State</FormLabel>
                      <FormControl>
                        <div className="relative">
                          <select
                            className="flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 appearance-none cursor-pointer"
                            value={field.value}
                            onChange={field.onChange}
                            data-testid="select-state"
                          >
                            <option value="" disabled>Select state</option>
                            {US_STATES.map((state) => (
                              <option key={state} value={state}>
                                {state}
                              </option>
                            ))}
                          </select>
                          <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 opacity-50 pointer-events-none" />
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="city"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>City (Optional)</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="e.g., Austin"
                          {...field}
                          data-testid="input-city"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <FormField
                control={form.control}
                name="entityType"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Entity Type</FormLabel>
                    <FormControl>
                      <div className="relative">
                        <select
                          className="flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 appearance-none cursor-pointer"
                          value={field.value}
                          onChange={field.onChange}
                          data-testid="select-entity-type"
                        >
                          <option value="Unincorporated Association">
                            Unincorporated Association
                          </option>
                        </select>
                        <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 opacity-50 pointer-events-none" />
                      </div>
                    </FormControl>
                    <FormDescription>
                      PMAs are typically filed as Unincorporated Associations
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="flex gap-3 pt-4">
                <Link href="/">
                  <Button type="button" variant="outline" data-testid="button-cancel">
                    Cancel
                  </Button>
                </Link>
                <Button
                  type="submit"
                  disabled={createMutation.isPending}
                  className="gap-2"
                  data-testid="button-create-pma"
                >
                  {createMutation.isPending && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Create PMA
                </Button>
              </div>
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  );
}

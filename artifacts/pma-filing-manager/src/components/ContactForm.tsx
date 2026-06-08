import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { MessageSquare, Send, CheckCircle, AlertCircle } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";

interface ContactFormProps {
  pmaId?: number;
  pmaName?: string;
}

export function ContactForm({ pmaId, pmaName }: ContactFormProps) {
  const { toast } = useToast();
  const [formData, setFormData] = useState({
    senderName: "",
    senderEmail: "",
    subject: "",
    content: ""
  });
  const [submitted, setSubmitted] = useState(false);

  const submitMutation = useMutation({
    mutationFn: async () => {
      return apiRequest("POST", "/api/messages", {
        ...formData,
        pmaId: pmaId || null
      });
    },
    onSuccess: () => {
      setSubmitted(true);
      toast({
        title: "Message Sent",
        description: "Your question has been submitted. We'll get back to you soon!",
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to send message. Please try again.",
        variant: "destructive",
      });
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.senderName || !formData.senderEmail || !formData.subject || !formData.content) {
      toast({
        title: "Missing Fields",
        description: "Please fill out all fields.",
        variant: "destructive",
      });
      return;
    }
    submitMutation.mutate();
  };

  if (submitted) {
    return (
      <Card>
        <CardContent className="pt-6">
          <div className="text-center py-8">
            <CheckCircle className="h-12 w-12 text-green-500 mx-auto mb-4" />
            <h3 className="text-lg font-semibold mb-2">Message Sent!</h3>
            <p className="text-muted-foreground mb-4">
              Thank you for your question. Michael Blake, Trustee of Forgotten Formula PMA, 
              will review and respond to your inquiry.
            </p>
            <Button variant="outline" onClick={() => {
              setSubmitted(false);
              setFormData({ senderName: "", senderEmail: "", subject: "", content: "" });
            }} data-testid="button-send-another">
              Send Another Message
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MessageSquare className="h-5 w-5" />
          Have a Question?
        </CardTitle>
        <CardDescription>
          Send a message to Michael Blake, Trustee of Forgotten Formula PMA
          {pmaName && <span className="block mt-1">Regarding: {pmaName}</span>}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="senderName">Your Name</Label>
              <Input
                id="senderName"
                value={formData.senderName}
                onChange={(e) => setFormData({ ...formData, senderName: e.target.value })}
                placeholder="Dr. John Smith"
                data-testid="input-sender-name"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="senderEmail">Your Email</Label>
              <Input
                id="senderEmail"
                type="email"
                value={formData.senderEmail}
                onChange={(e) => setFormData({ ...formData, senderEmail: e.target.value })}
                placeholder="john@clinic.com"
                data-testid="input-sender-email"
              />
            </div>
          </div>
          
          <div className="space-y-2">
            <Label htmlFor="subject">Subject</Label>
            <Input
              id="subject"
              value={formData.subject}
              onChange={(e) => setFormData({ ...formData, subject: e.target.value })}
              placeholder="Question about filing process..."
              data-testid="input-subject"
            />
          </div>
          
          <div className="space-y-2">
            <Label htmlFor="content">Your Question</Label>
            <Textarea
              id="content"
              value={formData.content}
              onChange={(e) => setFormData({ ...formData, content: e.target.value })}
              placeholder="Please describe your question or concern..."
              className="min-h-[120px]"
              data-testid="textarea-content"
            />
          </div>
          
          <div className="flex items-center gap-2 text-sm text-muted-foreground bg-blue-50 dark:bg-blue-950/30 p-3 rounded-lg">
            <AlertCircle className="h-4 w-4 text-blue-500 flex-shrink-0" />
            <span>
              Your message will be sent directly to the FFPMA Trustee via email. 
              Expect a response within 24-48 hours.
            </span>
          </div>
          
          <Button 
            type="submit" 
            className="w-full" 
            disabled={submitMutation.isPending}
            data-testid="button-submit-message"
          >
            <Send className="h-4 w-4 mr-2" />
            {submitMutation.isPending ? "Sending..." : "Send Message"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

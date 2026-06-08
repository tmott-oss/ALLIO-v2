import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { PageMeta } from "@/components/PageMeta";
import { 
  MessageSquare, Send, Trash2, CheckCircle, Clock, 
  User, Building2, Mail, Reply, RefreshCw
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { 
  Dialog, 
  DialogContent, 
  DialogDescription, 
  DialogHeader, 
  DialogTitle,
  DialogFooter 
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { ContactMessage, Pma } from "@shared/schema";

export default function AdminMessages() {
  const { toast } = useToast();
  const [selectedContactMessage, setSelectedContactMessage] = useState<ContactMessage | null>(null);
  const [replyContent, setReplyContent] = useState("");

  const { data: messages = [], isLoading, refetch } = useQuery<ContactMessage[]>({
    queryKey: ["/api/messages"],
  });

  const { data: pmas = [] } = useQuery<Pma[]>({
    queryKey: ["/api/pmas"],
  });

  const replyMutation = useMutation({
    mutationFn: async ({ id, reply }: { id: number; reply: string }) => {
      return apiRequest("POST", `/api/messages/${id}/reply`, { 
        reply, 
        repliedBy: "Michael Blake, Trustee" 
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/messages"] });
      toast({ title: "Reply Sent", description: "Your reply has been saved." });
      setSelectedContactMessage(null);
      setReplyContent("");
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to send reply", variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      return apiRequest("DELETE", `/api/messages/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/messages"] });
      toast({ title: "Deleted", description: "Message has been deleted." });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to delete message", variant: "destructive" });
    },
  });

  const getPmaName = (pmaId: number | null) => {
    if (!pmaId) return "General Inquiry";
    const pma = pmas.find(p => p.id === pmaId);
    return pma?.name || "Unknown Clinic";
  };

  const pendingMessages = messages.filter(m => m.status === "pending");
  const answeredMessages = messages.filter(m => m.status === "answered");

  return (
    <div className="p-6 space-y-6">
      <PageMeta title="Messages" description="View and respond to clinic portal messages and inquiries." />
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <MessageSquare className="h-6 w-6" />
            Message Center
          </h1>
          <p className="text-muted-foreground">Manage questions from clinic members</p>
        </div>
        <Button variant="outline" onClick={() => refetch()} data-testid="button-refresh-messages">
          <RefreshCw className="h-4 w-4 mr-2" />
          Refresh
        </Button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Total Messages</p>
                <p className="text-2xl font-bold">{messages.length}</p>
              </div>
              <MessageSquare className="h-8 w-8 text-muted-foreground" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Pending</p>
                <p className="text-2xl font-bold text-orange-600">{pendingMessages.length}</p>
              </div>
              <Clock className="h-8 w-8 text-orange-500" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Answered</p>
                <p className="text-2xl font-bold text-green-600">{answeredMessages.length}</p>
              </div>
              <CheckCircle className="h-8 w-8 text-green-500" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Messages List */}
      <Card>
        <CardHeader>
          <CardTitle>All Messages</CardTitle>
          <CardDescription>Questions and inquiries from clinic portal users</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="text-center py-8 text-muted-foreground">Loading messages...</div>
          ) : messages.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              No messages yet. Questions from clinic portals will appear here.
            </div>
          ) : (
            <div className="space-y-4">
              {messages.map((message) => (
                <div 
                  key={message.id} 
                  className={`border rounded-lg p-4 ${message.status === 'pending' ? 'border-orange-200 bg-orange-50/50 dark:bg-orange-950/20' : ''}`}
                  data-testid={`message-${message.id}`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-2">
                        <Badge variant={message.status === 'pending' ? 'secondary' : 'outline'}>
                          {message.status === 'pending' ? (
                            <><Clock className="h-3 w-3 mr-1" /> Pending</>
                          ) : (
                            <><CheckCircle className="h-3 w-3 mr-1" /> Answered</>
                          )}
                        </Badge>
                        <Badge variant="outline">
                          <Building2 className="h-3 w-3 mr-1" />
                          {getPmaName(message.pmaId)}
                        </Badge>
                        {message.emailNotificationSent && (
                          <Badge variant="outline" className="text-green-600">
                            <Mail className="h-3 w-3 mr-1" /> Email Sent
                          </Badge>
                        )}
                      </div>
                      <h3 className="font-semibold text-lg">{message.subject}</h3>
                      <div className="flex items-center gap-4 text-sm text-muted-foreground mt-1">
                        <span className="flex items-center gap-1">
                          <User className="h-3 w-3" />
                          {message.senderName}
                        </span>
                        <span>{message.senderEmail}</span>
                        <span>{new Date(message.createdAt).toLocaleDateString()}</span>
                      </div>
                      <p className="mt-3 text-muted-foreground">{message.content}</p>
                      
                      {message.adminReply && (
                        <div className="mt-4 p-3 bg-green-50 dark:bg-green-950/30 rounded-lg border border-green-200">
                          <p className="text-sm font-medium text-green-700 dark:text-green-400 mb-1">
                            Reply from {message.repliedBy || 'Admin'}:
                          </p>
                          <p className="text-sm">{message.adminReply}</p>
                        </div>
                      )}
                    </div>
                    
                    <div className="flex flex-col gap-2">
                      <Button
                        size="sm"
                        variant={message.status === 'pending' ? 'default' : 'outline'}
                        onClick={() => {
                          setSelectedContactMessage(message);
                          setReplyContent(message.adminReply || "");
                        }}
                        data-testid={`button-reply-${message.id}`}
                      >
                        <Reply className="h-4 w-4 mr-1" />
                        {message.status === 'pending' ? 'Reply' : 'Edit Reply'}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-red-500 hover:text-red-700"
                        onClick={() => deleteMutation.mutate(message.id)}
                        disabled={deleteMutation.isPending}
                        data-testid={`button-delete-${message.id}`}
                      >
                        <Trash2 className="h-4 w-4 mr-1" />
                        Delete
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Reply Dialog */}
      <Dialog open={!!selectedContactMessage} onOpenChange={() => setSelectedContactMessage(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Reply to Message</DialogTitle>
            <DialogDescription>
              Responding to: {selectedContactMessage?.subject}
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4">
            <div className="bg-muted p-3 rounded-lg">
              <p className="text-sm font-medium mb-1">Original Message:</p>
              <p className="text-sm text-muted-foreground">{selectedContactMessage?.content}</p>
            </div>
            
            <div>
              <label className="text-sm font-medium">Your Reply:</label>
              <Textarea
                value={replyContent}
                onChange={(e) => setReplyContent(e.target.value)}
                placeholder="Type your reply here..."
                className="mt-2 min-h-[150px]"
                data-testid="textarea-reply"
              />
            </div>
          </div>
          
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelectedContactMessage(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (selectedContactMessage && replyContent.trim()) {
                  replyMutation.mutate({ id: selectedContactMessage.id, reply: replyContent });
                }
              }}
              disabled={!replyContent.trim() || replyMutation.isPending}
              data-testid="button-send-reply"
            >
              <Send className="h-4 w-4 mr-2" />
              {replyMutation.isPending ? "Sending..." : "Send Reply"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

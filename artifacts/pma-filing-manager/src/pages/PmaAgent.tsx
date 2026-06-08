import { useState, useRef, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { PageMeta } from "@/components/PageMeta";
import { 
  Bot, Send, Loader2, Sparkles, FileText, Scale, Calculator, 
  CheckCircle, FolderSync, RefreshCw, ExternalLink, ChevronRight,
  Building2, Briefcase, FileCheck, AlertCircle
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { Pma, DriveFile } from "@shared/schema";

interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: Date;
}

interface AutomationTask {
  id: string;
  name: string;
  description: string;
  category: string;
}

const CATEGORY_ICONS: Record<string, any> = {
  documents: FileText,
  filing: FileCheck,
  tax: Calculator,
  review: Scale,
  compliance: AlertCircle,
};

export default function PmaAgent() {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState("chat");
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [selectedPma, setSelectedPma] = useState<string>("");
  const [driveUrl, setDriveUrl] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  const { data: pmas = [], isLoading: pmasLoading } = useQuery<Pma[]>({
    queryKey: ["/api/pmas"],
  });

  const { data: tasks = [], isLoading: tasksLoading } = useQuery<AutomationTask[]>({
    queryKey: ["/api/agent/tasks"],
  });

  const { data: driveFiles = [], refetch: refetchDriveFiles } = useQuery<DriveFile[]>({
    queryKey: ["/api/drive/files"],
  });

  const syncMutation = useMutation({
    mutationFn: async (folderUrl: string) => {
      return apiRequest("POST", "/api/drive/sync", { 
        folderUrl,
        pmaId: selectedPma || undefined
      });
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["/api/drive/files"] });
      toast({
        title: "Files Synced",
        description: `${data.synced} files imported from Google Drive.`,
      });
      refetchDriveFiles();
    },
    onError: () => {
      toast({
        title: "Sync Failed",
        description: "Failed to sync Google Drive files. Please check the folder URL.",
        variant: "destructive",
      });
    },
  });

  const generateMutation = useMutation({
    mutationFn: async ({ documentType }: { documentType: string }) => {
      return apiRequest("POST", "/api/agent/generate", {
        documentType,
        pmaId: selectedPma || undefined,
      });
    },
    onSuccess: (data: any) => {
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: data.content,
          timestamp: new Date(),
        },
      ]);
      setActiveTab("chat");
    },
    onError: () => {
      toast({
        title: "Generation Failed",
        description: "Failed to generate document.",
        variant: "destructive",
      });
    },
  });

  const analyzeMutation = useMutation({
    mutationFn: async ({ fileId, analysisType }: { fileId: number; analysisType: string }) => {
      return apiRequest("POST", "/api/agent/analyze", { fileId, analysisType });
    },
    onSuccess: (data: any) => {
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: data.analysis,
          timestamp: new Date(),
        },
      ]);
      setActiveTab("chat");
    },
  });

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSendMessage = async (content: string) => {
    if (!content.trim() || isLoading) return;

    const userMessage: Message = {
      id: crypto.randomUUID(),
      role: "user",
      content: content.trim(),
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    setIsLoading(true);

    try {
      const response = await fetch("/api/agent/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: content,
          pmaId: selectedPma || undefined,
        }),
      });

      if (!response.ok) throw new Error("Failed to get response");

      const reader = response.body?.getReader();
      if (!reader) throw new Error("No response body");

      const assistantMessage: Message = {
        id: crypto.randomUUID(),
        role: "assistant",
        content: "",
        timestamp: new Date(),
      };

      setMessages((prev) => [...prev, assistantMessage]);

      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          try {
            const data = JSON.parse(line.slice(6));
            if (data.content) {
              setMessages((prev) =>
                prev.map((msg) =>
                  msg.id === assistantMessage.id
                    ? { ...msg, content: msg.content + data.content }
                    : msg
                )
              );
            }
          } catch {
            // Ignore parse errors
          }
        }
      }
    } catch (error) {
      console.error("Chat error:", error);
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: "I encountered an error. Please try again.",
          timestamp: new Date(),
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage(input);
    }
  };

  const handleTaskClick = (task: AutomationTask) => {
    if (task.category === "documents") {
      generateMutation.mutate({ documentType: task.id.replace("generate-", "") });
    } else {
      handleSendMessage(`Help me with: ${task.name} - ${task.description}`);
    }
  };

  const groupedTasks = tasks.reduce((acc, task) => {
    if (!acc[task.category]) acc[task.category] = [];
    acc[task.category].push(task);
    return acc;
  }, {} as Record<string, AutomationTask[]>);

  const parentPmas = pmas.filter((p) => !p.parentId);

  if (pmasLoading || tasksLoading) {
    return (
      <div className="h-full flex items-center justify-center min-h-[50vh]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      <PageMeta title="PMA Agent" description="AI-powered PMA compliance agent for document generation and automation." />
      <div className="p-6 border-b">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-lg bg-gradient-to-br from-purple-500 to-indigo-600 flex items-center justify-center">
              <Sparkles className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-bold">PMA Automation Agent</h1>
              <p className="text-muted-foreground">
                Expert in PMA law, federal tax compliance, and accounting
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Select value={selectedPma || "all"} onValueChange={(v) => setSelectedPma(v === "all" ? "" : v)}>
              <SelectTrigger className="w-[220px]" data-testid="select-pma-context">
                <SelectValue placeholder="Select PMA context" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All PMAs</SelectItem>
                {parentPmas.map((pma) => (
                  <SelectItem key={pma.id} value={pma.id.toString()}>
                    {pma.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      <div className="flex-1 flex min-h-0">
        <div className="flex-1 flex flex-col min-w-0">
          <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col">
            <div className="px-6 pt-4">
              <TabsList>
                <TabsTrigger value="chat" data-testid="tab-chat">Chat</TabsTrigger>
                <TabsTrigger value="tasks" data-testid="tab-tasks">Automation Tasks</TabsTrigger>
                <TabsTrigger value="files" data-testid="tab-files">Imported Files</TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="chat" className="flex-1 flex flex-col mt-0 min-h-0">
              {messages.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center p-6">
                  <div className="w-20 h-20 rounded-full bg-gradient-to-br from-purple-500/20 to-indigo-500/10 flex items-center justify-center mb-6">
                    <Bot className="h-10 w-10 text-purple-500" />
                  </div>
                  <h2 className="text-xl font-semibold mb-2">PMA Expert Agent Ready</h2>
                  <p className="text-muted-foreground text-center mb-6 max-w-md">
                    Ask me about PMA law, Form 8832, Form 1120, EIN applications, 
                    tax planning, or any compliance questions.
                  </p>
                  <div className="flex flex-wrap gap-2 justify-center max-w-xl">
                    {[
                      "What deductions can my PMA claim on Form 1120?",
                      "How do I structure divisional PMAs for multiple clinics?",
                      "Explain Form 8832 filing requirements",
                    ].map((prompt) => (
                      <Button
                        key={prompt}
                        variant="outline"
                        size="sm"
                        onClick={() => handleSendMessage(prompt)}
                        className="text-xs"
                        data-testid={`button-quick-prompt`}
                      >
                        {prompt}
                      </Button>
                    ))}
                  </div>
                </div>
              ) : (
                <ScrollArea className="flex-1 p-6" ref={scrollRef}>
                  <div className="space-y-4 max-w-3xl mx-auto">
                    {messages.map((message) => (
                      <div
                        key={message.id}
                        className={`flex gap-3 ${message.role === "user" ? "justify-end" : ""}`}
                      >
                        {message.role === "assistant" && (
                          <Avatar className="w-8 h-8 shrink-0">
                            <AvatarFallback className="bg-purple-500 text-white">
                              <Bot className="h-4 w-4" />
                            </AvatarFallback>
                          </Avatar>
                        )}
                        <div
                          className={`max-w-[80%] rounded-lg px-4 py-3 ${
                            message.role === "user"
                              ? "bg-primary text-primary-foreground"
                              : "bg-muted"
                          }`}
                        >
                          <div className="prose prose-sm dark:prose-invert max-w-none whitespace-pre-wrap">
                            {message.content}
                            {isLoading && message.role === "assistant" && !message.content && (
                              <div className="flex items-center gap-2">
                                <Loader2 className="h-4 w-4 animate-spin" />
                                <span>Analyzing...</span>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              )}

              <div className="p-6 border-t bg-background">
                <div className="max-w-3xl mx-auto flex gap-3">
                  <Textarea
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="Ask about PMA law, tax compliance, accounting..."
                    className="resize-none min-h-[52px] max-h-32"
                    disabled={isLoading}
                    data-testid="textarea-agent-input"
                  />
                  <Button
                    onClick={() => handleSendMessage(input)}
                    disabled={!input.trim() || isLoading}
                    className="shrink-0"
                    data-testid="button-send-agent"
                  >
                    {isLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                  </Button>
                </div>
              </div>
            </TabsContent>

            <TabsContent value="tasks" className="flex-1 p-6 overflow-auto">
              <div className="max-w-4xl mx-auto space-y-6">
                {Object.entries(groupedTasks).map(([category, categoryTasks]) => {
                  const Icon = CATEGORY_ICONS[category] || Briefcase;
                  return (
                    <Card key={category}>
                      <CardHeader className="pb-3">
                        <CardTitle className="flex items-center gap-2 text-base capitalize">
                          <Icon className="h-5 w-5 text-primary" />
                          {category}
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {categoryTasks.map((task) => (
                            <button
                              key={task.id}
                              onClick={() => handleTaskClick(task)}
                              className="flex items-start gap-3 p-4 rounded-lg border hover:bg-muted/50 text-left transition-colors"
                              disabled={generateMutation.isPending}
                              data-testid={`button-task-${task.id}`}
                            >
                              <CheckCircle className="h-5 w-5 text-muted-foreground shrink-0 mt-0.5" />
                              <div className="flex-1">
                                <div className="font-medium text-sm">{task.name}</div>
                                <div className="text-xs text-muted-foreground">{task.description}</div>
                              </div>
                              <ChevronRight className="h-4 w-4 text-muted-foreground" />
                            </button>
                          ))}
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </TabsContent>

            <TabsContent value="files" className="flex-1 p-6 overflow-auto">
              <div className="max-w-4xl mx-auto space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <FolderSync className="h-5 w-5 text-primary" />
                      Sync Google Drive
                    </CardTitle>
                    <CardDescription>
                      Import files from a Google Drive folder for analysis
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="flex gap-3">
                      <Input
                        value={driveUrl}
                        onChange={(e) => setDriveUrl(e.target.value)}
                        placeholder="Paste Google Drive folder URL..."
                        className="flex-1"
                        data-testid="input-drive-url"
                      />
                      <Button
                        onClick={() => syncMutation.mutate(driveUrl)}
                        disabled={!driveUrl || syncMutation.isPending}
                        className="gap-2"
                        data-testid="button-sync-drive"
                      >
                        {syncMutation.isPending ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <RefreshCw className="h-4 w-4" />
                        )}
                        Sync Files
                      </Button>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Imported Files ({driveFiles.length})</CardTitle>
                    <CardDescription>
                      Files imported from Google Drive for analysis
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {driveFiles.length === 0 ? (
                      <div className="text-center py-8 text-muted-foreground">
                        No files imported yet. Sync a Google Drive folder to get started.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {driveFiles.map((file) => (
                          <div
                            key={file.id}
                            className="flex items-center gap-3 p-3 rounded-lg border"
                          >
                            <FileText className="h-5 w-5 text-muted-foreground" />
                            <div className="flex-1 min-w-0">
                              <div className="font-medium text-sm truncate">{file.name}</div>
                              <div className="text-xs text-muted-foreground">
                                {file.mimeType}
                              </div>
                            </div>
                            <div className="flex gap-2">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => analyzeMutation.mutate({ 
                                  fileId: file.id, 
                                  analysisType: "compliance" 
                                })}
                                disabled={analyzeMutation.isPending}
                                data-testid={`button-analyze-${file.id}`}
                              >
                                Analyze
                              </Button>
                              {file.webViewLink && (
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  asChild
                                >
                                  <a href={file.webViewLink} target="_blank" rel="noopener noreferrer">
                                    <ExternalLink className="h-4 w-4" />
                                  </a>
                                </Button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
}

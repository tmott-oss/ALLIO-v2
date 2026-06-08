import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Separator } from "@/components/ui/separator";
import {
  Zap,
  Search,
  BookOpen,
  Shield,
  AlertTriangle,
  Star,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Radio,
  Atom,
  History,
  Activity,
  Heart,
  Waves,
  Scale,
  Clock,
  ShoppingCart,
  FileText,
  Brain,
  Globe,
} from "lucide-react";

const API_BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

interface KBCategory {
  id: string;
  name: string;
  description: string;
  sortOrder: number;
}

interface KBEntry {
  id: string;
  category: string;
  title: string;
  content: string;
  tags: string[];
  source: string;
  importance: "critical" | "high" | "medium" | "reference";
}

interface KBStats {
  totalEntries: number;
  categories: Record<string, number>;
  byImportance: { critical: number; high: number; medium: number; reference: number };
  totalCategories: number;
}

const categoryIcons: Record<string, typeof Zap> = {
  "platform-position": Shield,
  "modern-plasma-science": Atom,
  "foundational-science": History,
  "frequency-principles": Waves,
  "biological-mechanisms": Activity,
  "polarity-bioelectrics": Globe,
  "clinical-protocols": FileText,
  "vitaset-schumann": Heart,
  "suppression-history": Scale,
  "age-regression": Brain,
  "buying-guide": ShoppingCart,
};

const importanceColors: Record<string, string> = {
  critical: "bg-red-500/20 text-red-300 border-red-500/30",
  high: "bg-amber-500/20 text-amber-300 border-amber-500/30",
  medium: "bg-blue-500/20 text-blue-300 border-blue-500/30",
  reference: "bg-zinc-500/20 text-zinc-400 border-zinc-500/30",
};

function KBEntryCard({ entry }: { entry: KBEntry }) {
  const [expanded, setExpanded] = useState(false);
  const previewLength = 300;
  const needsTruncation = entry.content.length > previewLength;

  return (
    <Card className="bg-zinc-900/60 border-zinc-700/50 hover:border-cyan-500/20 transition-all">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1">
            <CardTitle className="text-white text-base leading-snug">{entry.title}</CardTitle>
            <div className="flex items-center gap-2 mt-2">
              <Badge variant="outline" className={importanceColors[entry.importance]}>
                {entry.importance}
              </Badge>
              <span className="text-xs text-zinc-500">{entry.source}</span>
            </div>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="text-sm text-zinc-300 whitespace-pre-line leading-relaxed">
          {expanded || !needsTruncation
            ? entry.content
            : entry.content.substring(0, previewLength) + "..."}
        </div>
        {needsTruncation && (
          <Button
            variant="ghost"
            size="sm"
            className="mt-3 text-cyan-400 hover:text-cyan-300 hover:bg-cyan-500/10 px-2"
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? (
              <>
                <ChevronUp className="w-4 h-4 mr-1" /> Show Less
              </>
            ) : (
              <>
                <ChevronDown className="w-4 h-4 mr-1" /> Read Full Entry
              </>
            )}
          </Button>
        )}
        <div className="flex flex-wrap gap-1.5 mt-3">
          {entry.tags.map(tag => (
            <Badge
              key={tag}
              variant="outline"
              className="bg-zinc-800/60 border-zinc-600/40 text-zinc-400 text-xs"
            >
              {tag}
            </Badge>
          ))}
        </div>
        <a
          href="/pulsedtech-kb?topic=jimmi-pt-master-library"
          title="Source: Jimmi PT Master Library 2025 — click for provenance details"
          className="mt-3 inline-flex items-center gap-1 text-[10px] text-emerald-300/80 hover:text-emerald-200 underline-offset-2 hover:underline"
          data-testid="provenance-link"
        >
          <Shield className="w-3 h-3" />
          <span>Source: Jimmi PT Master Library 2025</span>
        </a>
      </CardContent>
    </Card>
  );
}

const FREQUENCY_KB_TAGS = new Set([
  "frequency",
  "frequencies",
  "resonance",
  "rife",
  "solfeggio",
  "schumann",
  "pemf",
  "scalar",
  "plasma",
  "p3v4",
  "vitaset",
  "mor",
  "hz",
]);

function isFrequencyRelatedKbEntry(entry: KBEntry): boolean {
  if (entry.category && /freq|resonance|plasma|protocol|hz/i.test(entry.category)) return true;
  return entry.tags.some(t => FREQUENCY_KB_TAGS.has(t.toLowerCase()));
}

export default function PulsedTechKBPage() {
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<string | null>(null);

  const { data: categories = [] } = useQuery<KBCategory[]>({
    queryKey: ["pulsedtech-kb-categories"],
    queryFn: () => fetch(`${API_BASE}/api/pulsedtech/kb/categories`).then(r => r.json()),
  });

  const { data: stats } = useQuery<KBStats>({
    queryKey: ["pulsedtech-kb-stats"],
    queryFn: () => fetch(`${API_BASE}/api/pulsedtech/kb/stats`).then(r => r.json()),
  });

  const { data: searchResults } = useQuery<KBEntry[]>({
    queryKey: ["pulsedtech-kb-search", searchQuery],
    queryFn: () =>
      fetch(`${API_BASE}/api/pulsedtech/kb/search?q=${encodeURIComponent(searchQuery)}`).then(r =>
        r.json()
      ),
    enabled: searchQuery.length >= 2,
  });

  const { data: categoryEntries } = useQuery<KBEntry[]>({
    queryKey: ["pulsedtech-kb-entries", activeCategory],
    queryFn: () => {
      const url = activeCategory
        ? `${API_BASE}/api/pulsedtech/kb/entries?category=${activeCategory}`
        : `${API_BASE}/api/pulsedtech/kb/entries`;
      return fetch(url).then(r => r.json());
    },
  });

  const displayEntries = searchQuery.length >= 2 ? searchResults : categoryEntries;

  return (
    <div className="min-h-screen bg-gradient-to-b from-zinc-950 via-zinc-900 to-zinc-950 p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="p-3 bg-gradient-to-br from-cyan-500/20 to-violet-500/20 rounded-2xl border border-cyan-500/20">
              <BookOpen className="w-8 h-8 text-cyan-400" />
            </div>
            <div>
              <h1 className="text-3xl font-bold text-white tracking-tight">
                PulsedTech Knowledge Base
              </h1>
              <p className="text-zinc-400 mt-1">
                Comprehensive reference for PulsedTech plasma technology, frequency science, and
                clinical protocols
              </p>
            </div>
          </div>
          <a
            href="https://www.pulsedtechresearch.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2 bg-zinc-800/50 border border-zinc-700/50 rounded-lg text-zinc-300 hover:text-white hover:border-zinc-600 transition-all text-sm"
          >
            <ExternalLink className="w-4 h-4" /> pulsedtechresearch.com
          </a>
        </div>

        <Card className="bg-zinc-900/40 border-zinc-700/30">
          <CardContent className="pt-4 pb-4">
            <div className="flex items-center gap-3 p-3 bg-amber-500/5 border border-amber-500/20 rounded-lg">
              <AlertTriangle className="w-5 h-5 text-amber-400 flex-shrink-0" />
              <p className="text-sm text-amber-200/80">
                FFPMA exclusively supports PulsedTech Research devices (P3V4, VitaSet). No other
                frequency devices (Spooky2, RF clones, contact-electrode machines) are endorsed or
                supported within this platform.
              </p>
            </div>
          </CardContent>
        </Card>

        {stats && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Card className="bg-zinc-900/60 border-zinc-700/50">
              <CardContent className="pt-5 text-center">
                <BookOpen className="w-5 h-5 text-cyan-400 mx-auto mb-2" />
                <div className="text-2xl font-bold text-white">{stats.totalEntries}</div>
                <div className="text-xs text-zinc-400 mt-1">Knowledge Entries</div>
              </CardContent>
            </Card>
            <Card className="bg-zinc-900/60 border-zinc-700/50">
              <CardContent className="pt-5 text-center">
                <Shield className="w-5 h-5 text-red-400 mx-auto mb-2" />
                <div className="text-2xl font-bold text-white">{stats.byImportance.critical}</div>
                <div className="text-xs text-zinc-400 mt-1">Critical Policies</div>
              </CardContent>
            </Card>
            <Card className="bg-zinc-900/60 border-zinc-700/50">
              <CardContent className="pt-5 text-center">
                <Star className="w-5 h-5 text-amber-400 mx-auto mb-2" />
                <div className="text-2xl font-bold text-white">{stats.byImportance.high}</div>
                <div className="text-xs text-zinc-400 mt-1">High Priority</div>
              </CardContent>
            </Card>
            <Card className="bg-zinc-900/60 border-zinc-700/50">
              <CardContent className="pt-5 text-center">
                <Radio className="w-5 h-5 text-violet-400 mx-auto mb-2" />
                <div className="text-2xl font-bold text-white">{stats.totalCategories}</div>
                <div className="text-xs text-zinc-400 mt-1">Categories</div>
              </CardContent>
            </Card>
          </div>
        )}

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-zinc-500" />
          <Input
            className="bg-zinc-800/50 border-zinc-700/50 text-white pl-10 h-12 text-base"
            placeholder="Search knowledge base... (e.g., plasma, MOR, safety, VitaSet, RAG protocol)"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
          />
        </div>

        {searchQuery.length >= 2 ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-white">
                Search Results for "{searchQuery}"
              </h2>
              <Badge variant="outline" className="text-zinc-400 border-zinc-600">
                {displayEntries?.length || 0} results
              </Badge>
            </div>
            {displayEntries && displayEntries.length > 0 ? (
              <div className="space-y-4">
                {displayEntries.map(entry => (
                  <KBEntryCard key={entry.id} entry={entry} />
                ))}
              </div>
            ) : (
              <Card className="bg-zinc-900/60 border-zinc-700/50 border-dashed">
                <CardContent className="py-12 text-center">
                  <Search className="w-12 h-12 text-zinc-600 mx-auto mb-3" />
                  <p className="text-zinc-400">No results found for "{searchQuery}"</p>
                </CardContent>
              </Card>
            )}
          </div>
        ) : (
          <div className="grid lg:grid-cols-4 gap-6">
            <div className="lg:col-span-1 space-y-2">
              <h3 className="text-sm font-semibold text-zinc-400 uppercase tracking-wider mb-3 px-1">
                Categories
              </h3>
              <button
                onClick={() => setActiveCategory(null)}
                className={`w-full text-left px-3 py-2.5 rounded-lg text-sm transition-all flex items-center gap-2 ${
                  activeCategory === null
                    ? "bg-cyan-500/10 text-cyan-300 border border-cyan-500/20"
                    : "text-zinc-400 hover:text-white hover:bg-zinc-800/50"
                }`}
              >
                <BookOpen className="w-4 h-4" />
                All Entries
                {stats && (
                  <span className="ml-auto text-xs opacity-60">{stats.totalEntries}</span>
                )}
              </button>
              {categories
                .sort((a, b) => a.sortOrder - b.sortOrder)
                .map(cat => {
                  const Icon = categoryIcons[cat.id] || FileText;
                  return (
                    <button
                      key={cat.id}
                      onClick={() => setActiveCategory(cat.id)}
                      className={`w-full text-left px-3 py-2.5 rounded-lg text-sm transition-all flex items-center gap-2 ${
                        activeCategory === cat.id
                          ? "bg-cyan-500/10 text-cyan-300 border border-cyan-500/20"
                          : "text-zinc-400 hover:text-white hover:bg-zinc-800/50"
                      }`}
                    >
                      <Icon className="w-4 h-4 flex-shrink-0" />
                      <span className="truncate">{cat.name}</span>
                      {stats?.categories[cat.id] && (
                        <span className="ml-auto text-xs opacity-60 flex-shrink-0">
                          {stats.categories[cat.id]}
                        </span>
                      )}
                    </button>
                  );
                })}
            </div>

            <div className="lg:col-span-3 space-y-4">
              {activeCategory && (
                <div className="mb-2">
                  <h2 className="text-xl font-semibold text-white">
                    {categories.find(c => c.id === activeCategory)?.name}
                  </h2>
                  <p className="text-sm text-zinc-400 mt-1">
                    {categories.find(c => c.id === activeCategory)?.description}
                  </p>
                </div>
              )}
              {displayEntries && displayEntries.length > 0 ? (
                displayEntries.map(entry => <KBEntryCard key={entry.id} entry={entry} />)
              ) : (
                <Card className="bg-zinc-900/60 border-zinc-700/50 border-dashed">
                  <CardContent className="py-12 text-center">
                    <BookOpen className="w-12 h-12 text-zinc-600 mx-auto mb-3" />
                    <p className="text-zinc-400">Loading knowledge base entries...</p>
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";

interface FlagEvent {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  actorId: string;
  actorName: string | null;
  createdAt: string | null;
}

interface ArtifactFlag {
  id: string;
  artifactType: string;
  artifactId: string;
  memberId: string;
  clinicId: string | null;
  severity: string;
  message: string;
  status: string;
  createdAt: string;
  events?: FlagEvent[];
}

type StatusValue = "open" | "in_review" | "resolved" | "dismissed";
type SeverityValue = "low" | "normal" | "high";

const STATUSES: StatusValue[] = ["open", "in_review", "resolved", "dismissed"];
const SEVERITIES: SeverityValue[] = ["low", "normal", "high"];

const STATUS_LABEL: Record<StatusValue, string> = {
  open: "Open",
  in_review: "In review",
  resolved: "Resolved",
  dismissed: "Dismissed",
};

const SEVERITY_COLOR: Record<string, string> = {
  high: "#c33",
  normal: "#888",
  low: "#0a7",
};

function artifactLink(type: string, id: string): string | null {
  if (type === "protocol") return `/protocol-presentation/?id=${encodeURIComponent(id)}`;
  if (type === "research") return `/resources/research/${encodeURIComponent(id)}`;
  if (type === "peptide") return `/resources/peptide-console?conversation=${encodeURIComponent(id)}`;
  return null;
}

export default function TrusteeArtifactFlagsPage() {
  const [items, setItems] = useState<ArtifactFlag[]>([]);
  const [statusFilter, setStatusFilter] = useState<StatusValue | "all">("open");
  const [severityFilter, setSeverityFilter] = useState<SeverityValue | "all">("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actingId, setActingId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const apiBase = import.meta.env.BASE_URL || "/";
  const apiUrl = (p: string) => `${apiBase}api/trustee/${p}`.replace(/\/+/g, "/").replace(":/", "://");

  async function fetchData() {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== "all") qs.set("status", statusFilter);
      if (severityFilter !== "all") qs.set("severity", severityFilter);
      const r = await fetch(`${apiUrl("artifact-flags")}?${qs.toString()}`, {
        credentials: "include",
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      setItems(j.items || []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, severityFilter]);

  async function transition(id: string, next: StatusValue) {
    setActingId(id);
    setError("");
    try {
      const r = await fetch(`${apiUrl("artifact-flags")}/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      // Refetch the freshly-written audit event for this row so the
      // history expander reflects the change without a full reload.
      let newEvents: FlagEvent[] | undefined;
      try {
        const er = await fetch(`${apiUrl("artifact-flags")}/${id}/events`, {
          credentials: "include",
        });
        if (er.ok) {
          const ej = await er.json();
          newEvents = ej.items || [];
        }
      } catch {
        // Non-fatal; the next list refresh will pick up the events.
      }
      // Optimistically update in-place; the row may also drop out of
      // view if a status filter is active.
      setItems((prev) =>
        prev
          .map((it) =>
            it.id === id
              ? { ...it, status: next, events: newEvents ?? it.events }
              : it,
          )
          .filter((it) => statusFilter === "all" || it.status === statusFilter),
      );
    } catch (e: any) {
      setError(`Update failed: ${e.message}`);
    } finally {
      setActingId(null);
    }
  }

  return (
    <div
      style={{
        padding: 24,
        fontFamily: "system-ui, sans-serif",
        maxWidth: 1100,
        margin: "0 auto",
      }}
      data-testid="trustee-artifact-flags-page"
    >
      <h1 style={{ marginBottom: 8 }}>Member-raised AI flags</h1>
      <p style={{ color: "#555", marginTop: 0 }}>
        Members who open the "How this was built" expander on an AI-generated
        artifact can raise a flag here. Triage by moving each item through
        Open → In review → Resolved or Dismissed.
      </p>

      <div
        style={{
          display: "flex",
          gap: 16,
          marginBottom: 16,
          flexWrap: "wrap",
          alignItems: "center",
        }}
      >
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <span style={{ fontSize: 13, color: "#666" }}>Status:</span>
          {(["all", ...STATUSES] as Array<StatusValue | "all">).map((s) => (
            <button
              key={s}
              onClick={() => setStatusFilter(s)}
              style={{
                padding: "6px 12px",
                border: "1px solid #ccc",
                borderRadius: 6,
                background: statusFilter === s ? "#222" : "#fff",
                color: statusFilter === s ? "#fff" : "#222",
                cursor: "pointer",
                fontSize: 13,
              }}
              data-testid={`filter-status-${s}`}
            >
              {s === "all" ? "All" : STATUS_LABEL[s]}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <span style={{ fontSize: 13, color: "#666" }}>Severity:</span>
          {(["all", ...SEVERITIES] as Array<SeverityValue | "all">).map((s) => (
            <button
              key={s}
              onClick={() => setSeverityFilter(s)}
              style={{
                padding: "6px 12px",
                border: "1px solid #ccc",
                borderRadius: 6,
                background: severityFilter === s ? "#222" : "#fff",
                color: severityFilter === s ? "#fff" : "#222",
                cursor: "pointer",
                fontSize: 13,
                textTransform: "capitalize",
              }}
              data-testid={`filter-severity-${s}`}
            >
              {s}
            </button>
          ))}
        </div>
        <button
          onClick={fetchData}
          style={{
            marginLeft: "auto",
            padding: "6px 14px",
            border: "1px solid #ccc",
            borderRadius: 6,
            background: "#f5f5f5",
            cursor: "pointer",
          }}
          data-testid="refresh"
        >
          Refresh
        </button>
      </div>

      {error && (
        <div
          style={{
            background: "#fee",
            border: "1px solid #c00",
            padding: 10,
            borderRadius: 6,
            marginBottom: 16,
          }}
          data-testid="error"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div data-testid="loading">Loading…</div>
      ) : items.length === 0 ? (
        <div
          style={{
            padding: 24,
            textAlign: "center",
            color: "#888",
            border: "1px dashed #ccc",
            borderRadius: 8,
          }}
          data-testid="empty"
        >
          No flags match the current filters.
        </div>
      ) : (
        <ul
          style={{
            listStyle: "none",
            padding: 0,
            display: "flex",
            flexDirection: "column",
            gap: 12,
          }}
          data-testid="flag-list"
        >
          {items.map((f) => {
            const link = artifactLink(f.artifactType, f.artifactId);
            const sevColor = SEVERITY_COLOR[f.severity] ?? "#888";
            return (
              <li
                key={f.id}
                style={{
                  border: "1px solid #ddd",
                  borderRadius: 8,
                  padding: 16,
                  background: "#fafafa",
                }}
                data-testid={`flag-${f.id}`}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: 12,
                    flexWrap: "wrap",
                  }}
                >
                  <div>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <span
                        style={{
                          background: sevColor,
                          color: "#fff",
                          padding: "2px 8px",
                          borderRadius: 4,
                          fontSize: 11,
                          textTransform: "uppercase",
                          letterSpacing: 0.5,
                        }}
                        data-testid={`severity-${f.id}`}
                      >
                        {f.severity}
                      </span>
                      <strong style={{ fontSize: 14, textTransform: "capitalize" }}>
                        {f.artifactType}
                      </strong>
                      <span style={{ fontFamily: "monospace", fontSize: 13 }}>
                        {f.artifactId}
                      </span>
                      {link && (
                        <a
                          href={link}
                          target="_blank"
                          rel="noreferrer"
                          style={{ fontSize: 12, color: "#06c" }}
                          data-testid={`open-artifact-${f.id}`}
                        >
                          Open ↗
                        </a>
                      )}
                    </div>
                    <div style={{ fontSize: 12, color: "#666", marginTop: 4 }}>
                      Member {f.memberId}
                      {f.clinicId ? ` · Clinic ${f.clinicId}` : ""} ·{" "}
                      {new Date(f.createdAt).toLocaleString()} ·{" "}
                      <span
                        style={{
                          padding: "1px 6px",
                          borderRadius: 4,
                          background: "#eee",
                        }}
                        data-testid={`status-${f.id}`}
                      >
                        {STATUS_LABEL[(f.status as StatusValue) ?? "open"] ?? f.status}
                      </span>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {STATUSES.filter((s) => s !== f.status).map((s) => (
                      <button
                        key={s}
                        onClick={() => transition(f.id, s)}
                        disabled={actingId === f.id}
                        style={{
                          padding: "6px 10px",
                          background: s === "resolved" ? "#0a7" : s === "dismissed" ? "#888" : s === "in_review" ? "#06c" : "#fff",
                          color: s === "open" ? "#222" : "#fff",
                          border: "1px solid #ccc",
                          borderRadius: 6,
                          cursor: "pointer",
                          fontSize: 12,
                        }}
                        data-testid={`transition-${f.id}-${s}`}
                      >
                        {STATUS_LABEL[s]}
                      </button>
                    ))}
                  </div>
                </div>
                <div
                  style={{
                    marginTop: 10,
                    fontSize: 13,
                    color: "#333",
                    whiteSpace: "pre-wrap",
                  }}
                  data-testid={`message-${f.id}`}
                >
                  {f.message}
                </div>
                <div style={{ marginTop: 10 }}>
                  <button
                    onClick={() =>
                      setExpandedId((cur) => (cur === f.id ? null : f.id))
                    }
                    style={{
                      background: "none",
                      border: "none",
                      color: "#06c",
                      cursor: "pointer",
                      fontSize: 12,
                      padding: 0,
                    }}
                    data-testid={`toggle-history-${f.id}`}
                  >
                    {expandedId === f.id ? "▼" : "▶"} History
                    {f.events && f.events.length > 0
                      ? ` (${f.events.length})`
                      : ""}
                  </button>
                  {expandedId === f.id && (
                    <div
                      style={{
                        marginTop: 8,
                        padding: 10,
                        background: "#fff",
                        border: "1px solid #e5e5e5",
                        borderRadius: 6,
                      }}
                      data-testid={`history-${f.id}`}
                    >
                      {!f.events || f.events.length === 0 ? (
                        <div style={{ fontSize: 12, color: "#888" }}>
                          No status changes recorded yet.
                        </div>
                      ) : (
                        <ul
                          style={{
                            listStyle: "none",
                            padding: 0,
                            margin: 0,
                            display: "flex",
                            flexDirection: "column",
                            gap: 6,
                          }}
                        >
                          {f.events.map((e) => {
                            const from = (e.fromStatus as StatusValue) || null;
                            const to = (e.toStatus as StatusValue) || e.toStatus;
                            const fromLabel = from
                              ? STATUS_LABEL[from] ?? from
                              : "—";
                            const toLabel =
                              STATUS_LABEL[to as StatusValue] ?? e.toStatus;
                            return (
                              <li
                                key={e.id}
                                style={{
                                  fontSize: 12,
                                  color: "#444",
                                  display: "flex",
                                  gap: 8,
                                  flexWrap: "wrap",
                                }}
                                data-testid={`history-event-${e.id}`}
                              >
                                <span style={{ color: "#888" }}>
                                  {e.createdAt
                                    ? new Date(e.createdAt).toLocaleString()
                                    : "—"}
                                </span>
                                <span>
                                  <strong>
                                    {e.actorName || e.actorId}
                                  </strong>
                                </span>
                                <span>
                                  {fromLabel} → <strong>{toLabel}</strong>
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

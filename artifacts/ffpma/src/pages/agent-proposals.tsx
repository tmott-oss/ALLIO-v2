import { useEffect, useState } from "react";

interface AgentProposal {
  id: string;
  agentId: string;
  proposingAgent: string;
  targetPath: string;
  category: string;
  proposedDiff: string;
  rationale: string | null;
  currentVersionId: string | null;
  status: string;
  createdAt: string;
  expiresAt: string;
  rejectionReason: string | null;
}

type StatusFilter = "pending" | "approved" | "rejected" | "expired";

export default function AgentProposalsPage() {
  const [items, setItems] = useState<AgentProposal[]>([]);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("pending");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actingId, setActingId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [digesting, setDigesting] = useState(false);
  const [digestMsg, setDigestMsg] = useState("");

  const apiBase = import.meta.env.BASE_URL || "/";
  const apiUrl = (p: string) => `${apiBase}api/sentinel/${p}`;

  async function fetchData() {
    setLoading(true);
    setError("");
    try {
      const r = await fetch(apiUrl(`agent-proposals?status=${statusFilter}`), { credentials: "include" });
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
  }, [statusFilter]);

  async function approve(id: string) {
    setActingId(id);
    try {
      const r = await fetch(apiUrl(`agent-proposals/${id}/approve`), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      await fetchData();
    } catch (e: any) {
      setError(`Approve failed: ${e.message}`);
    } finally {
      setActingId(null);
    }
  }

  async function reject(id: string) {
    if (!rejectReason.trim()) {
      setError("A one-line rejection reason is required.");
      return;
    }
    setActingId(id);
    try {
      const r = await fetch(apiUrl(`agent-proposals/${id}/reject`), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: rejectReason.trim() }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setRejectingId(null);
      setRejectReason("");
      await fetchData();
    } catch (e: any) {
      setError(`Reject failed: ${e.message}`);
    } finally {
      setActingId(null);
    }
  }

  async function digestNow() {
    setDigesting(true);
    setDigestMsg("");
    try {
      const r = await fetch(apiUrl("agent-proposals/digest-now"), {
        method: "POST",
        credentials: "include",
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
      setDigestMsg(j.sent ? `Digest sent. Pending: ${j.pending}, expired: ${j.expired}` : "No pending proposals — digest suppressed.");
    } catch (e: any) {
      setDigestMsg(`Failed: ${e.message}`);
    } finally {
      setDigesting(false);
    }
  }

  return (
    <div style={{ padding: 24, fontFamily: "system-ui, sans-serif", maxWidth: 1100, margin: "0 auto" }}>
      <h1 style={{ marginBottom: 8 }}>Auto-Implementer Proposals</h1>
      <p style={{ color: "#555", marginTop: 0 }}>
        Proposed prompt & behavior changes from the auto-implementer. Nothing ships until you approve it.
      </p>

      <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
        {(["pending", "approved", "rejected", "expired"] as StatusFilter[]).map((s) => (
          <button
            key={s}
            onClick={() => setStatusFilter(s)}
            style={{
              padding: "6px 14px",
              border: "1px solid #ccc",
              borderRadius: 6,
              background: statusFilter === s ? "#222" : "#fff",
              color: statusFilter === s ? "#fff" : "#222",
              cursor: "pointer",
              textTransform: "capitalize",
            }}
            data-testid={`filter-${s}`}
          >
            {s}
          </button>
        ))}
        <button
          onClick={digestNow}
          disabled={digesting}
          style={{ marginLeft: "auto", padding: "6px 14px", border: "1px solid #ccc", borderRadius: 6, background: "#f5f5f5", cursor: "pointer" }}
          data-testid="digest-now"
        >
          {digesting ? "Sending…" : "Send digest now"}
        </button>
      </div>
      {digestMsg && <div style={{ marginBottom: 12, color: "#444" }}>{digestMsg}</div>}

      {error && <div style={{ background: "#fee", border: "1px solid #c00", padding: 10, borderRadius: 6, marginBottom: 16 }}>{error}</div>}

      {loading ? (
        <div>Loading…</div>
      ) : items.length === 0 ? (
        <div style={{ padding: 24, textAlign: "center", color: "#888", border: "1px dashed #ccc", borderRadius: 8 }}>
          No {statusFilter} proposals.
        </div>
      ) : (
        <ul style={{ listStyle: "none", padding: 0, display: "flex", flexDirection: "column", gap: 12 }}>
          {items.map((p) => (
            <li key={p.id} style={{ border: "1px solid #ddd", borderRadius: 8, padding: 16, background: "#fafafa" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                <div>
                  <strong style={{ fontSize: 15 }}>[{p.agentId}]</strong>{" "}
                  <span style={{ fontFamily: "monospace", fontSize: 13 }}>{p.targetPath}</span>
                  <div style={{ fontSize: 12, color: "#666", marginTop: 4 }}>
                    {p.category} · proposed by {p.proposingAgent} ·{" "}
                    created {new Date(p.createdAt).toLocaleString()} ·{" "}
                    expires {new Date(p.expiresAt).toLocaleDateString()}
                  </div>
                </div>
                {p.status === "pending" && (
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      onClick={() => approve(p.id)}
                      disabled={actingId === p.id}
                      style={{ padding: "6px 14px", background: "#0a7", color: "#fff", border: "none", borderRadius: 6, cursor: "pointer" }}
                      data-testid={`approve-${p.id}`}
                    >
                      Approve
                    </button>
                    <button
                      onClick={() => { setRejectingId(p.id); setRejectReason(""); }}
                      disabled={actingId === p.id}
                      style={{ padding: "6px 14px", background: "#c33", color: "#fff", border: "none", borderRadius: 6, cursor: "pointer" }}
                      data-testid={`reject-${p.id}`}
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>

              {p.rationale && (
                <div style={{ marginTop: 10, fontSize: 13, color: "#333" }}>
                  <em>Rationale:</em> {p.rationale}
                </div>
              )}

              {p.rejectionReason && (
                <div style={{ marginTop: 10, fontSize: 13, color: "#900" }}>
                  <em>Rejected:</em> {p.rejectionReason}
                </div>
              )}

              <details style={{ marginTop: 10 }}>
                <summary style={{ cursor: "pointer", fontSize: 13, color: "#06c" }}>
                  View proposed change ({p.proposedDiff.length} chars)
                </summary>
                <pre style={{
                  background: "#1e1e1e",
                  color: "#dcdcdc",
                  padding: 12,
                  borderRadius: 6,
                  fontSize: 12,
                  maxHeight: 400,
                  overflow: "auto",
                  marginTop: 8,
                }}>{p.proposedDiff}</pre>
              </details>

              {rejectingId === p.id && (
                <div style={{ marginTop: 12, padding: 12, border: "1px solid #f99", borderRadius: 6, background: "#fff8f8" }}>
                  <label style={{ display: "block", fontSize: 13, marginBottom: 6 }}>
                    Rejection reason (sent back to {p.proposingAgent} as training context):
                  </label>
                  <input
                    type="text"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="One line — what was wrong with this proposal?"
                    style={{ width: "100%", padding: 8, fontSize: 13, border: "1px solid #ccc", borderRadius: 4 }}
                    data-testid={`reject-reason-${p.id}`}
                  />
                  <div style={{ marginTop: 8, display: "flex", gap: 8 }}>
                    <button
                      onClick={() => reject(p.id)}
                      disabled={!rejectReason.trim() || actingId === p.id}
                      style={{ padding: "6px 14px", background: "#c33", color: "#fff", border: "none", borderRadius: 6, cursor: "pointer" }}
                      data-testid={`confirm-reject-${p.id}`}
                    >
                      Confirm reject
                    </button>
                    <button
                      onClick={() => { setRejectingId(null); setRejectReason(""); }}
                      style={{ padding: "6px 14px", background: "#fff", border: "1px solid #ccc", borderRadius: 6, cursor: "pointer" }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

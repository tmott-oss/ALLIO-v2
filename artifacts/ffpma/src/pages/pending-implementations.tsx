import { useState, useEffect } from "react";

interface PendingOutput {
  id: string;
  fileName: string;
  agentId: string;
  category: string;
  status: string;
  createdAt: string;
  targetPath: string | null;
  driveFileId: string;
  mimeType: string | null;
}

interface Proposal {
  id: string;
  agentId: string;
  targetFile: string;
  proposedDiff: string;
  description: string;
  status: string;
  createdAt: string;
}

interface QueueItem {
  id: string;
  sourceType: string;
  sourceId: string;
  targetComponent: string;
  changeType: string;
  priority: string;
  description: string;
  sourceAgentId: string | null;
  sourceDriveFileId: string | null;
  status: string;
  implementedAt: string | null;
  deployedAt: string | null;
  createdAt: string;
}

interface PendingData {
  pendingOutputs: { items: PendingOutput[]; total: number };
  pendingProposals: { items: Proposal[]; total: number };
  implementTasks: {
    total: number;
    rubberStamped: number;
    byStatus: Record<string, number>;
  };
  outputStatusCounts: Array<{ status: string; count: string }>;
}

interface QueueData {
  items: QueueItem[];
  total: number;
  needsRepublish: number;
  statusCounts: Array<{ status: string; count: string }>;
}

export default function PendingImplementationsPage() {
  const [data, setData] = useState<PendingData | null>(null);
  const [queueData, setQueueData] = useState<QueueData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<"outputs" | "proposals" | "queue" | "tasks" | "activity">("outputs");
  const [activityData, setActivityData] = useState<any | null>(null);
  const [activityDays, setActivityDays] = useState(7);
  const [activityLoading, setActivityLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [flagging, setFlagging] = useState(false);
  const [flagResult, setFlagResult] = useState("");
  const [deployingAll, setDeployingAll] = useState(false);

  const apiBase = import.meta.env.BASE_URL || "/";
  const apiUrl = (path: string) => `${apiBase}api/sentinel/${path}`;

  async function fetchData() {
    setLoading(true);
    try {
      const [mainRes, queueRes] = await Promise.all([
        fetch(apiUrl("pending-implementations"), { credentials: "include" }),
        fetch(apiUrl("implementation-queue"), { credentials: "include" }),
      ]);
      if (!mainRes.ok) throw new Error(`HTTP ${mainRes.status}`);
      setData(await mainRes.json());
      if (queueRes.ok) {
        setQueueData(await queueRes.json());
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { fetchData(); }, []);

  async function fetchActivity(days: number) {
    setActivityLoading(true);
    try {
      const res = await fetch(apiUrl(`trustee-activity?days=${days}`), { credentials: "include" });
      if (res.ok) setActivityData(await res.json());
    } finally {
      setActivityLoading(false);
    }
  }

  useEffect(() => {
    if (activeTab === "activity") fetchActivity(activityDays);
  }, [activeTab, activityDays]);

  async function reviewOutput(id: string, action: string) {
    setActionLoading(id);
    try {
      await fetch(apiUrl(`pending-implementations/${id}/review`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action }),
      });
      await fetchData();
    } finally {
      setActionLoading(null);
    }
  }

  async function bulkReview(action: string) {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setActionLoading("bulk");
    try {
      await fetch(apiUrl("pending-implementations/bulk-review"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ ids, action }),
      });
      setSelectedIds(new Set());
      await fetchData();
    } finally {
      setActionLoading(null);
    }
  }

  async function reviewProposal(id: string, action: string) {
    setActionLoading(id);
    try {
      await fetch(apiUrl(`proposals/${id}/review`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ action }),
      });
      await fetchData();
    } finally {
      setActionLoading(null);
    }
  }

  async function updateQueueStatus(id: string, status: string) {
    setActionLoading(id);
    try {
      await fetch(apiUrl(`implementation-queue/${id}/status`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ status }),
      });
      await fetchData();
    } finally {
      setActionLoading(null);
    }
  }

  async function markAllDeployed() {
    setDeployingAll(true);
    try {
      await fetch(apiUrl("implementation-queue/mark-all-deployed"), {
        method: "POST",
        credentials: "include",
      });
      await fetchData();
    } finally {
      setDeployingAll(false);
    }
  }

  async function flagRubberStamped() {
    setFlagging(true);
    try {
      const res = await fetch(apiUrl("flag-rubber-stamped"), {
        method: "POST",
        credentials: "include",
      });
      const result = await res.json();
      setFlagResult(result.message || `Flagged ${result.flagged} tasks`);
      await fetchData();
    } finally {
      setFlagging(false);
    }
  }

  function toggleSelect(id: string) {
    const s = new Set(selectedIds);
    if (s.has(id)) s.delete(id); else s.add(id);
    setSelectedIds(s);
  }

  function selectAll() {
    const items = data?.pendingOutputs.items || [];
    setSelectedIds(new Set(items.map(i => i.id)));
  }

  const driveUrl = (fileId: string, mimeType?: string | null) => {
    if (!fileId) return "#";
    if (mimeType === "application/vnd.google-apps.document") return `https://docs.google.com/document/d/${fileId}/edit`;
    if (mimeType === "application/vnd.google-apps.spreadsheet") return `https://docs.google.com/spreadsheets/d/${fileId}/edit`;
    if (mimeType === "application/vnd.google-apps.presentation") return `https://docs.google.com/presentation/d/${fileId}/edit`;
    if (mimeType === "application/vnd.google-apps.folder") return `https://drive.google.com/drive/folders/${fileId}`;
    return `https://drive.google.com/file/d/${fileId}/view`;
  };

  const priorityColor = (p: string) => {
    if (p === "high") return "#f85149";
    if (p === "medium") return "#f0883e";
    return "#8b949e";
  };

  const statusColor = (s: string) => {
    if (s === "queued") return "#58a6ff";
    if (s === "in_progress") return "#f0883e";
    if (s === "implemented") return "#d29922";
    if (s === "deployed") return "#3fb950";
    if (s === "cancelled") return "#8b949e";
    return "#c9d1d9";
  };

  const needsRepublish = (queueData?.needsRepublish || 0) > 0;

  return (
    <div style={{ padding: 24, maxWidth: 1400, margin: "0 auto", fontFamily: "system-ui, -apple-system, sans-serif", color: "#e0e0e0", background: "#0d1117" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
        <h1 style={{ margin: 0, fontSize: 24, color: "#58a6ff" }}>Pending Implementations</h1>
        <a href="/trustee" style={{ color: "#8b949e", textDecoration: "none", fontSize: 14 }}>← Back to Trustee Dashboard</a>
      </div>

      {needsRepublish && (
        <div style={{ padding: 16, background: "linear-gradient(135deg, #3d2600 0%, #2d1b00 100%)", border: "2px solid #d29922", borderRadius: 12, marginBottom: 20, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: "#f0883e", marginBottom: 4 }}>
              Needs Republish
            </div>
            <div style={{ fontSize: 13, color: "#d2a8ff" }}>
              {queueData?.needsRepublish} change(s) implemented but not yet deployed. Republish the app to make them live.
            </div>
          </div>
          <button
            onClick={markAllDeployed}
            disabled={deployingAll}
            style={{ padding: "8px 20px", background: "#238636", color: "white", border: "none", borderRadius: 6, cursor: "pointer", fontSize: 13, fontWeight: 600, whiteSpace: "nowrap" }}
          >
            {deployingAll ? "Marking..." : "Mark All Deployed"}
          </button>
        </div>
      )}

      {error && (
        <div style={{ padding: 12, background: "#3d1f1f", border: "1px solid #f85149", borderRadius: 8, marginBottom: 16, color: "#f85149" }}>
          {error}
        </div>
      )}

      {loading && (
        <div style={{ textAlign: "center", padding: 40, color: "#8b949e" }}>Loading...</div>
      )}

      {data && !loading && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 16, marginBottom: 24 }}>
            <div style={{ padding: 16, background: "#161b22", border: "1px solid #30363d", borderRadius: 8 }}>
              <div style={{ fontSize: 28, fontWeight: 700, color: "#f0883e" }}>{data.pendingOutputs.total}</div>
              <div style={{ fontSize: 13, color: "#8b949e" }}>Pending Outputs</div>
            </div>
            <div style={{ padding: 16, background: "#161b22", border: "1px solid #30363d", borderRadius: 8 }}>
              <div style={{ fontSize: 28, fontWeight: 700, color: "#d2a8ff" }}>{data.pendingProposals.total}</div>
              <div style={{ fontSize: 13, color: "#8b949e" }}>AI Proposals</div>
            </div>
            <div style={{ padding: 16, background: "#161b22", border: "1px solid #30363d", borderRadius: 8 }}>
              <div style={{ fontSize: 28, fontWeight: 700, color: "#58a6ff" }}>
                {queueData?.items?.filter(i => i.status === "queued").length ?? 0}
              </div>
              <div style={{ fontSize: 13, color: "#8b949e" }}>Queued for Replit</div>
            </div>
            <div style={{ padding: 16, background: "#161b22", border: "1px solid #30363d", borderRadius: 8 }}>
              <div style={{ fontSize: 28, fontWeight: 700, color: "#d29922" }}>{queueData?.needsRepublish || 0}</div>
              <div style={{ fontSize: 13, color: "#8b949e" }}>Needs Republish</div>
            </div>
            <div style={{ padding: 16, background: "#161b22", border: "1px solid #30363d", borderRadius: 8 }}>
              <div style={{ fontSize: 28, fontWeight: 700, color: "#f85149" }}>{data.implementTasks.rubberStamped}</div>
              <div style={{ fontSize: 13, color: "#8b949e" }}>Rubber-Stamped</div>
              {data.implementTasks.rubberStamped > 0 && (
                <button
                  onClick={flagRubberStamped}
                  disabled={flagging}
                  style={{ marginTop: 8, padding: "4px 10px", background: "#da3633", color: "white", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 12 }}
                >
                  {flagging ? "Flagging..." : "Flag for Audit"}
                </button>
              )}
              {flagResult && (
                <div style={{ marginTop: 4, fontSize: 11, color: "#3fb950" }}>{flagResult}</div>
              )}
            </div>
          </div>

          <div style={{ display: "flex", gap: 1, background: "#30363d", borderRadius: "8px 8px 0 0", overflow: "hidden", marginBottom: 0 }}>
            {(["outputs", "proposals", "queue", "tasks", "activity"] as const).map(tab => {
              const labels: Record<string, string> = {
                outputs: `Pending Outputs (${data.pendingOutputs.total})`,
                proposals: `AI Proposals (${data.pendingProposals.total})`,
                queue: `Implementation Queue (${queueData?.total || 0})`,
                tasks: "Status Breakdown",
                activity: "Trustee Activity",
              };
              const colors: Record<string, string> = {
                outputs: "#58a6ff", proposals: "#d2a8ff", queue: "#d29922", tasks: "#f0883e", activity: "#3fb950"
              };
              return (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  style={{ flex: 1, padding: "10px 16px", border: "none", cursor: "pointer", fontSize: 14, fontWeight: 500, background: activeTab === tab ? "#161b22" : "#0d1117", color: activeTab === tab ? colors[tab] : "#8b949e" }}
                >
                  {labels[tab]}
                </button>
              );
            })}
          </div>

          <div style={{ background: "#161b22", border: "1px solid #30363d", borderTop: "none", borderRadius: "0 0 8px 8px", padding: 16 }}>
            {activeTab === "outputs" && (
              <>
                <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
                  <button onClick={selectAll} style={{ padding: "6px 12px", background: "#21262d", border: "1px solid #30363d", color: "#c9d1d9", borderRadius: 4, cursor: "pointer", fontSize: 12 }}>
                    Select All
                  </button>
                  <button onClick={() => setSelectedIds(new Set())} style={{ padding: "6px 12px", background: "#21262d", border: "1px solid #30363d", color: "#c9d1d9", borderRadius: 4, cursor: "pointer", fontSize: 12 }}>
                    Clear
                  </button>
                  {selectedIds.size > 0 && (
                    <>
                      <button
                        onClick={() => bulkReview("archive")}
                        disabled={actionLoading === "bulk"}
                        style={{ padding: "6px 12px", background: "#30363d", border: "1px solid #484f58", color: "#c9d1d9", borderRadius: 4, cursor: "pointer", fontSize: 12 }}
                      >
                        Archive Selected ({selectedIds.size})
                      </button>
                      <button
                        onClick={() => bulkReview("approve")}
                        disabled={actionLoading === "bulk"}
                        style={{ padding: "6px 12px", background: "#238636", border: "none", color: "white", borderRadius: 4, cursor: "pointer", fontSize: 12 }}
                      >
                        Approve Selected ({selectedIds.size})
                      </button>
                    </>
                  )}
                </div>

                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                    <thead>
                      <tr style={{ borderBottom: "1px solid #30363d" }}>
                        <th style={{ padding: "8px 4px", textAlign: "left", color: "#8b949e", fontWeight: 500 }}></th>
                        <th style={{ padding: 8, textAlign: "left", color: "#8b949e", fontWeight: 500 }}>File</th>
                        <th style={{ padding: 8, textAlign: "left", color: "#8b949e", fontWeight: 500 }}>Agent</th>
                        <th style={{ padding: 8, textAlign: "left", color: "#8b949e", fontWeight: 500 }}>Category</th>
                        <th style={{ padding: 8, textAlign: "left", color: "#8b949e", fontWeight: 500 }}>Date</th>
                        <th style={{ padding: 8, textAlign: "right", color: "#8b949e", fontWeight: 500 }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.pendingOutputs.items.map(item => (
                        <tr key={item.id} style={{ borderBottom: "1px solid #21262d" }}>
                          <td style={{ padding: "8px 4px" }}>
                            <input
                              type="checkbox"
                              checked={selectedIds.has(item.id)}
                              onChange={() => toggleSelect(item.id)}
                            />
                          </td>
                          <td style={{ padding: 8, maxWidth: 300, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#c9d1d9" }}>
                            {item.driveFileId ? (
                              <a
                                href={driveUrl(item.driveFileId, item.mimeType)}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={item.fileName}
                                style={{ color: "#58a6ff", textDecoration: "none" }}
                              >
                                {item.fileName}
                              </a>
                            ) : item.fileName}
                          </td>
                          <td style={{ padding: 8 }}>
                            <span style={{ padding: "2px 8px", background: "#1f6feb33", color: "#58a6ff", borderRadius: 12, fontSize: 11 }}>
                              {item.agentId}
                            </span>
                          </td>
                          <td style={{ padding: 8, color: "#8b949e" }}>{item.category}</td>
                          <td style={{ padding: 8, color: "#8b949e", fontSize: 12 }}>
                            {new Date(item.createdAt).toLocaleDateString()}
                          </td>
                          <td style={{ padding: 8, textAlign: "right", whiteSpace: "nowrap" }}>
                            {item.driveFileId && (
                              <a
                                href={driveUrl(item.driveFileId, item.mimeType)}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{ padding: "3px 10px", background: "#1f6feb", color: "white", borderRadius: 4, fontSize: 12, marginLeft: 4, textDecoration: "none", display: "inline-block" }}
                              >
                                View
                              </a>
                            )}
                            <button onClick={() => reviewOutput(item.id, "approve")} disabled={actionLoading === item.id} style={{ padding: "3px 10px", background: "#238636", color: "white", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 12, marginLeft: 4 }}>Approve</button>
                            <button onClick={() => reviewOutput(item.id, "reject")} disabled={actionLoading === item.id} style={{ padding: "3px 10px", background: "#da3633", color: "white", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 12, marginLeft: 4 }}>Reject</button>
                            <button onClick={() => reviewOutput(item.id, "archive")} disabled={actionLoading === item.id} style={{ padding: "3px 10px", background: "#30363d", color: "#c9d1d9", border: "1px solid #484f58", borderRadius: 4, cursor: "pointer", fontSize: 12, marginLeft: 4 }}>Archive</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {activeTab === "proposals" && (
              <>
                {data.pendingProposals.items.map(item => (
                  <div key={item.id} style={{ padding: 16, border: "1px solid #30363d", borderRadius: 8, marginBottom: 12, background: "#0d1117" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
                      <div>
                        <span style={{ padding: "2px 8px", background: "#1f6feb33", color: "#58a6ff", borderRadius: 12, fontSize: 11, marginRight: 8 }}>
                          {item.agentId}
                        </span>
                        <span style={{ fontWeight: 600, color: "#c9d1d9" }}>{item.targetFile}</span>
                      </div>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button onClick={() => reviewProposal(item.id, "approved")} disabled={actionLoading === item.id} style={{ padding: "4px 12px", background: "#238636", color: "white", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 12 }}>Approve</button>
                        <button onClick={() => reviewProposal(item.id, "rejected")} disabled={actionLoading === item.id} style={{ padding: "4px 12px", background: "#da3633", color: "white", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 12 }}>Reject</button>
                      </div>
                    </div>
                    <div style={{ fontSize: 12, color: "#8b949e", marginBottom: 8 }}>{item.description}</div>
                    <pre style={{ padding: 12, background: "#161b22", border: "1px solid #30363d", borderRadius: 4, fontSize: 12, color: "#c9d1d9", whiteSpace: "pre-wrap", wordBreak: "break-word", maxHeight: 200, overflowY: "auto", margin: 0 }}>
                      {item.proposedDiff}
                    </pre>
                  </div>
                ))}
                {data.pendingProposals.items.length === 0 && (
                  <div style={{ textAlign: "center", padding: 40, color: "#8b949e" }}>No pending AI proposals</div>
                )}
              </>
            )}

            {activeTab === "queue" && (
              <>
                {queueData && queueData.items.length > 0 ? (
                  <>
                    <div style={{ display: "flex", gap: 12, marginBottom: 16, flexWrap: "wrap" }}>
                      {queueData.statusCounts.map(sc => (
                        <div key={sc.status} style={{ padding: "6px 14px", background: "#21262d", borderRadius: 20, fontSize: 12, color: statusColor(sc.status) }}>
                          {sc.status.replace(/_/g, " ")} ({sc.count})
                        </div>
                      ))}
                    </div>

                    <div style={{ overflowX: "auto" }}>
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                        <thead>
                          <tr style={{ borderBottom: "1px solid #30363d" }}>
                            <th style={{ padding: 8, textAlign: "left", color: "#8b949e", fontWeight: 500 }}>Target</th>
                            <th style={{ padding: 8, textAlign: "left", color: "#8b949e", fontWeight: 500 }}>Type</th>
                            <th style={{ padding: 8, textAlign: "left", color: "#8b949e", fontWeight: 500 }}>Priority</th>
                            <th style={{ padding: 8, textAlign: "left", color: "#8b949e", fontWeight: 500 }}>Agent</th>
                            <th style={{ padding: 8, textAlign: "left", color: "#8b949e", fontWeight: 500 }}>Status</th>
                            <th style={{ padding: 8, textAlign: "left", color: "#8b949e", fontWeight: 500 }}>Date</th>
                            <th style={{ padding: 8, textAlign: "right", color: "#8b949e", fontWeight: 500 }}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {queueData.items.map(item => (
                            <tr key={item.id} style={{ borderBottom: "1px solid #21262d" }}>
                              <td style={{ padding: 8, maxWidth: 250, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#c9d1d9" }} title={item.description}>
                                {item.targetComponent || "—"}
                              </td>
                              <td style={{ padding: 8 }}>
                                <span style={{ padding: "2px 8px", background: "#21262d", border: "1px solid #30363d", borderRadius: 12, fontSize: 11, color: "#c9d1d9" }}>
                                  {item.changeType}
                                </span>
                              </td>
                              <td style={{ padding: 8 }}>
                                <span style={{ fontSize: 12, fontWeight: 600, color: priorityColor(item.priority) }}>
                                  {item.priority}
                                </span>
                              </td>
                              <td style={{ padding: 8 }}>
                                <span style={{ padding: "2px 8px", background: "#1f6feb33", color: "#58a6ff", borderRadius: 12, fontSize: 11 }}>
                                  {item.sourceAgentId || "—"}
                                </span>
                              </td>
                              <td style={{ padding: 8 }}>
                                <span style={{ padding: "2px 10px", borderRadius: 12, fontSize: 11, fontWeight: 600, color: statusColor(item.status), background: `${statusColor(item.status)}22` }}>
                                  {item.status.replace(/_/g, " ")}
                                </span>
                              </td>
                              <td style={{ padding: 8, color: "#8b949e", fontSize: 12 }}>
                                {new Date(item.createdAt).toLocaleDateString()}
                              </td>
                              <td style={{ padding: 8, textAlign: "right", whiteSpace: "nowrap" }}>
                                {item.sourceDriveFileId && (
                                  <a
                                    href={driveUrl(item.sourceDriveFileId)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    style={{ padding: "3px 10px", background: "#1f6feb", color: "white", borderRadius: 4, fontSize: 12, marginLeft: 4, textDecoration: "none", display: "inline-block" }}
                                  >
                                    View
                                  </a>
                                )}
                                {item.status === "queued" && (
                                  <>
                                    <button onClick={() => updateQueueStatus(item.id, "in_progress")} disabled={actionLoading === item.id} style={{ padding: "3px 10px", background: "#1f6feb", color: "white", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 12, marginLeft: 4 }}>Start</button>
                                    <button onClick={() => updateQueueStatus(item.id, "cancelled")} disabled={actionLoading === item.id} style={{ padding: "3px 10px", background: "#30363d", color: "#c9d1d9", border: "1px solid #484f58", borderRadius: 4, cursor: "pointer", fontSize: 12, marginLeft: 4 }}>Cancel</button>
                                  </>
                                )}
                                {item.status === "in_progress" && (
                                  <button onClick={() => updateQueueStatus(item.id, "implemented")} disabled={actionLoading === item.id} style={{ padding: "3px 10px", background: "#238636", color: "white", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 12, marginLeft: 4 }}>Mark Done</button>
                                )}
                                {item.status === "implemented" && (
                                  <button onClick={() => updateQueueStatus(item.id, "deployed")} disabled={actionLoading === item.id} style={{ padding: "3px 10px", background: "#3fb950", color: "#0d1117", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 12, marginLeft: 4, fontWeight: 600 }}>Mark Deployed</button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : (
                  <div style={{ textAlign: "center", padding: 40, color: "#8b949e" }}>No items in the implementation queue</div>
                )}
              </>
            )}

            {activeTab === "activity" && (
              <>
                <div style={{ display: "flex", gap: 8, marginBottom: 16, alignItems: "center" }}>
                  <span style={{ color: "#8b949e", fontSize: 13 }}>Window:</span>
                  {[1, 7, 14, 30].map(d => (
                    <button
                      key={d}
                      onClick={() => setActivityDays(d)}
                      style={{
                        padding: "4px 12px", borderRadius: 4, fontSize: 12, cursor: "pointer",
                        background: activityDays === d ? "#1f6feb" : "#21262d",
                        color: activityDays === d ? "white" : "#c9d1d9",
                        border: "1px solid " + (activityDays === d ? "#1f6feb" : "#30363d"),
                      }}
                    >
                      {d === 1 ? "24h" : `${d}d`}
                    </button>
                  ))}
                </div>
                {activityLoading && (
                  <div style={{ textAlign: "center", padding: 20, color: "#8b949e" }}>Loading activity...</div>
                )}
                {activityData && !activityLoading && (
                  <>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12, marginBottom: 16 }}>
                      <div style={{ padding: 12, background: "#0d1117", border: "1px solid #30363d", borderRadius: 8 }}>
                        <div style={{ fontSize: 22, fontWeight: 700, color: "#58a6ff" }}>{activityData.totals.tasks_created || 0}</div>
                        <div style={{ fontSize: 12, color: "#8b949e" }}>Tasks Created</div>
                      </div>
                      <div style={{ padding: 12, background: "#0d1117", border: "1px solid #30363d", borderRadius: 8 }}>
                        <div style={{ fontSize: 22, fontWeight: 700, color: "#3fb950" }}>{activityData.totals.tasks_completed || 0}</div>
                        <div style={{ fontSize: 12, color: "#8b949e" }}>Completed</div>
                      </div>
                      <div style={{ padding: 12, background: "#0d1117", border: "1px solid #30363d", borderRadius: 8 }}>
                        <div style={{ fontSize: 22, fontWeight: 700, color: "#d29922" }}>{activityData.totals.evidence_verified || 0}</div>
                        <div style={{ fontSize: 12, color: "#8b949e" }}>Evidence Verified</div>
                      </div>
                      <div style={{ padding: 12, background: "#0d1117", border: "1px solid #30363d", borderRadius: 8 }}>
                        <div style={{ fontSize: 22, fontWeight: 700, color: "#d2a8ff" }}>{activityData.totals.cross_division || 0}</div>
                        <div style={{ fontSize: 12, color: "#8b949e" }}>Cross-Division</div>
                      </div>
                    </div>

                    <h3 style={{ margin: "16px 0 8px 0", color: "#c9d1d9", fontSize: 15 }}>Per-Agent Activity</h3>
                    <div style={{ overflowX: "auto" }}>
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                        <thead>
                          <tr style={{ borderBottom: "1px solid #30363d" }}>
                            <th style={{ padding: 8, textAlign: "left", color: "#8b949e" }}>Agent</th>
                            <th style={{ padding: 8, textAlign: "left", color: "#8b949e" }}>Division</th>
                            <th style={{ padding: 8, textAlign: "right", color: "#8b949e" }}>Created</th>
                            <th style={{ padding: 8, textAlign: "right", color: "#8b949e" }}>Completed</th>
                            <th style={{ padding: 8, textAlign: "right", color: "#8b949e" }}>Evidence ✓</th>
                            <th style={{ padding: 8, textAlign: "right", color: "#8b949e" }}>Open</th>
                            <th style={{ padding: 8, textAlign: "right", color: "#8b949e" }}>Failed</th>
                            <th style={{ padding: 8, textAlign: "left", color: "#8b949e" }}>Last Activity</th>
                          </tr>
                        </thead>
                        <tbody>
                          {activityData.perAgent.map((row: any) => {
                            const dormant = !row.last_activity_at ||
                              (Date.now() - new Date(row.last_activity_at).getTime()) > activityDays * 86400000;
                            return (
                              <tr key={row.agent_id} style={{ borderBottom: "1px solid #21262d", opacity: dormant ? 0.55 : 1 }}>
                                <td style={{ padding: 8, color: "#c9d1d9", fontWeight: 600 }}>{row.agent_id}</td>
                                <td style={{ padding: 8, color: "#8b949e" }}>{row.division}</td>
                                <td style={{ padding: 8, textAlign: "right", color: "#58a6ff" }}>{row.created_recent}</td>
                                <td style={{ padding: 8, textAlign: "right", color: "#3fb950" }}>{row.completed_recent}</td>
                                <td style={{ padding: 8, textAlign: "right", color: row.evidence_verified_recent > 0 ? "#d29922" : "#484f58" }}>{row.evidence_verified_recent}</td>
                                <td style={{ padding: 8, textAlign: "right", color: "#c9d1d9" }}>{row.open_now}</td>
                                <td style={{ padding: 8, textAlign: "right", color: row.failed_recent > 0 ? "#f85149" : "#484f58" }}>{row.failed_recent}</td>
                                <td style={{ padding: 8, color: "#8b949e", fontSize: 11 }}>
                                  {row.last_activity_at ? new Date(row.last_activity_at).toLocaleString() : "—"}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {activityData.perDivisionPerDay && activityData.perDivisionPerDay.length > 0 && (
                      <>
                        <h3 style={{ margin: "20px 0 8px 0", color: "#c9d1d9", fontSize: 15 }}>Per-Division Per-Day</h3>
                        <div style={{ overflowX: "auto" }}>
                          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                            <thead>
                              <tr style={{ borderBottom: "1px solid #30363d" }}>
                                <th style={{ padding: 8, textAlign: "left", color: "#8b949e" }}>Day</th>
                                <th style={{ padding: 8, textAlign: "left", color: "#8b949e" }}>Division</th>
                                <th style={{ padding: 8, textAlign: "right", color: "#8b949e" }}>Created</th>
                                <th style={{ padding: 8, textAlign: "right", color: "#8b949e" }}>Completed</th>
                              </tr>
                            </thead>
                            <tbody>
                              {activityData.perDivisionPerDay.map((row: any, i: number) => (
                                <tr key={i} style={{ borderBottom: "1px solid #21262d" }}>
                                  <td style={{ padding: 8, color: "#c9d1d9" }}>{String(row.day).slice(0, 10)}</td>
                                  <td style={{ padding: 8, color: "#8b949e" }}>{row.division}</td>
                                  <td style={{ padding: 8, textAlign: "right", color: "#58a6ff" }}>{row.created}</td>
                                  <td style={{ padding: 8, textAlign: "right", color: "#3fb950" }}>{row.completed}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}

                    {activityData.titleDiff && activityData.titleDiff.length > 0 && (
                      <>
                        <h3 style={{ margin: "20px 0 8px 0", color: "#c9d1d9", fontSize: 15 }}>
                          Today's Tasks vs Yesterday
                          {" "}
                          <span style={{ fontSize: 11, color: "#8b949e", fontWeight: 400 }}>
                            (red = identical title to yesterday — possible stale rotation)
                          </span>
                        </h3>
                        <div style={{ overflowX: "auto" }}>
                          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                            <thead>
                              <tr style={{ borderBottom: "1px solid #30363d" }}>
                                <th style={{ padding: 8, textAlign: "left", color: "#8b949e" }}>Agent</th>
                                <th style={{ padding: 8, textAlign: "left", color: "#8b949e" }}>Title</th>
                                <th style={{ padding: 8, textAlign: "left", color: "#8b949e" }}>Diff</th>
                              </tr>
                            </thead>
                            <tbody>
                              {activityData.titleDiff.map((row: any, i: number) => {
                                // Strip date suffix (YYYY-MM-DD) to detect rotation independent of date stamp
                                const stripDate = (s: string) => (s || "").replace(/\(\d{4}-\d{2}-\d{2}\)\s*$/, "").trim();
                                const sameStem = row.same_as_yesterday;
                                return (
                                  <tr key={i} style={{ borderBottom: "1px solid #21262d" }}>
                                    <td style={{ padding: 8, color: "#c9d1d9", fontWeight: 600 }}>{row.agent_id}</td>
                                    <td style={{ padding: 8, color: "#c9d1d9" }}>{stripDate(row.title)}</td>
                                    <td style={{ padding: 8, color: sameStem ? "#f85149" : "#3fb950", fontWeight: 600 }}>
                                      {sameStem ? "SAME" : "DIFFERENT"}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}

                    <h3 style={{ margin: "20px 0 8px 0", color: "#c9d1d9", fontSize: 15 }}>Cross-Division Coordination</h3>
                    {activityData.crossDivision.length === 0 ? (
                      <div style={{ padding: 16, color: "#8b949e", fontSize: 13, textAlign: "center", border: "1px dashed #30363d", borderRadius: 6 }}>
                        No cross-division coordination in this window.
                      </div>
                    ) : (
                      <div style={{ overflowX: "auto" }}>
                        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                          <thead>
                            <tr style={{ borderBottom: "1px solid #30363d" }}>
                              <th style={{ padding: 8, textAlign: "left", color: "#8b949e" }}>From</th>
                              <th style={{ padding: 8, textAlign: "left", color: "#8b949e" }}>To</th>
                              <th style={{ padding: 8, textAlign: "right", color: "#8b949e" }}>Requests</th>
                              <th style={{ padding: 8, textAlign: "left", color: "#8b949e" }}>Last Request</th>
                            </tr>
                          </thead>
                          <tbody>
                            {activityData.crossDivision.map((row: any, i: number) => (
                              <tr key={i} style={{ borderBottom: "1px solid #21262d" }}>
                                <td style={{ padding: 8, color: "#c9d1d9", fontWeight: 600 }}>{row.source_agent}</td>
                                <td style={{ padding: 8, color: "#d2a8ff", fontWeight: 600 }}>{row.target_agent}</td>
                                <td style={{ padding: 8, textAlign: "right", color: "#58a6ff" }}>{row.request_count}</td>
                                <td style={{ padding: 8, color: "#8b949e", fontSize: 11 }}>
                                  {row.last_request_at ? new Date(row.last_request_at).toLocaleString() : "—"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                )}
              </>
            )}

            {activeTab === "tasks" && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 16 }}>
                <div style={{ padding: 16, background: "#0d1117", border: "1px solid #30363d", borderRadius: 8 }}>
                  <h3 style={{ margin: "0 0 12px 0", color: "#c9d1d9", fontSize: 16 }}>IMPLEMENT Task Status</h3>
                  {Object.entries(data.implementTasks.byStatus).map(([status, count]) => (
                    <div key={status} style={{ display: "flex", justifyContent: "space-between", padding: "6px 0", borderBottom: "1px solid #21262d" }}>
                      <span style={{ color: "#8b949e", textTransform: "capitalize" }}>{status.replace(/_/g, " ")}</span>
                      <span style={{ color: "#c9d1d9", fontWeight: 600 }}>{count as number}</span>
                    </div>
                  ))}
                </div>
                <div style={{ padding: 16, background: "#0d1117", border: "1px solid #30363d", borderRadius: 8 }}>
                  <h3 style={{ margin: "0 0 12px 0", color: "#c9d1d9", fontSize: 16 }}>Output Status Totals</h3>
                  {data.outputStatusCounts.map(item => (
                    <div key={item.status} style={{ display: "flex", justifyContent: "space-between", padding: "6px 0", borderBottom: "1px solid #21262d" }}>
                      <span style={{ color: "#8b949e", textTransform: "capitalize" }}>{item.status.replace(/_/g, " ")}</span>
                      <span style={{ color: "#c9d1d9", fontWeight: 600 }}>{item.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

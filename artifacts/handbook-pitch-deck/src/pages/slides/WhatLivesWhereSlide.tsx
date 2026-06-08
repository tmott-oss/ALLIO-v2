export default function WhatLivesWhereSlide() {
  const rows = [
    { capability: "Create a membership account", surface: "forgottenformula.com", role: "Member / All", color: "#FFD700" },
    { capability: "Buy products & checkout", surface: "forgottenformula.com", role: "Member / Distributor", color: "#FFD700" },
    { capability: "Role assignment & onboarding invite", surface: "forgottenformula.com", role: "All", color: "#FFD700" },
    { capability: "AI-generated treatment protocols", surface: "Allio", role: "Doctor / Member", color: "#00D4AA" },
    { capability: "Training courses & certifications", surface: "Allio", role: "Doctor / Clinic / Distributor", color: "#00D4AA" },
    { capability: "Protocol review & approval queue", surface: "Allio", role: "Trustee", color: "#00D4AA" },
    { capability: "Member management & scheduling", surface: "Allio", role: "Clinic Admin", color: "#00D4AA" },
    { capability: "47-agent AI network & dashboards", surface: "Allio", role: "Trustee", color: "#00D4AA" },
    { capability: "File PMA paperwork & state addendums", surface: "PMA Filing Manager ↗", role: "Doctor / Clinic", color: "#3B9FDD" },
    { capability: "Manage member agreements", surface: "PMA Filing Manager ↗", role: "Trustee / Doctor", color: "#3B9FDD" },
    { capability: "Peptide research & stacking", surface: "Peptide Console ↗", role: "Doctor / Member", color: "#FFE44D" },
    { capability: "PARACELSUS AI consultations", surface: "Peptide Console ↗", role: "Doctor / Member", color: "#FFE44D" },
  ];

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0F1D30]">
      <div className="absolute inset-0 bg-gradient-to-tr from-[#1E3A5F]/15 via-transparent to-transparent" />

      <div className="relative flex flex-col h-full px-[7vw] py-[6vh]">
        <div className="mb-[3vh]">
          <p className="font-body text-[1.5vw] tracking-[0.2em] text-[#FFD700] uppercase mb-[1.5vh]">
            Quick Reference
          </p>
          <h2 className="font-display text-[3.5vw] leading-[1.05] text-[#F0F4F8]">
            What Lives Where
          </h2>
        </div>

        <div className="flex-1 flex flex-col">
          <div className="grid grid-cols-3 gap-x-[2vw] mb-[1.5vh] px-[1vw]">
            <p className="font-body text-[1.1vw] font-bold text-[#C8D6E5]/50 uppercase tracking-widest">Capability</p>
            <p className="font-body text-[1.1vw] font-bold text-[#C8D6E5]/50 uppercase tracking-widest">Lives In</p>
            <p className="font-body text-[1.1vw] font-bold text-[#C8D6E5]/50 uppercase tracking-widest">Relevant Role(s)</p>
          </div>

          <div className="flex-1 flex flex-col justify-between">
            {rows.map((row, i) => (
              <div
                key={i}
                className="grid grid-cols-3 gap-x-[2vw] px-[1vw] py-[0.9vh] rounded-[0.5vw] items-center"
                style={{ background: i % 2 === 0 ? "rgba(30,58,95,0.2)" : "transparent" }}
              >
                <p className="font-body text-[1.2vw] text-[#C8D6E5]/80">{row.capability}</p>
                <div className="flex items-center gap-[0.8vw]">
                  <div
                    className="w-[0.4vw] h-[0.4vw] rounded-full shrink-0"
                    style={{ background: row.color }}
                  />
                  <p className="font-body text-[1.2vw] font-semibold" style={{ color: row.color }}>
                    {row.surface}
                  </p>
                </div>
                <p className="font-body text-[1.2vw] text-[#C8D6E5]/55">{row.role}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-[2vh] flex gap-[3vw] justify-center">
          <div className="flex items-center gap-[0.8vw]">
            <div className="w-[0.8vw] h-[0.8vw] rounded-full bg-[#FFD700]" />
            <p className="font-body text-[1.1vw] text-[#C8D6E5]/60">forgottenformula.com (WP Shop)</p>
          </div>
          <div className="flex items-center gap-[0.8vw]">
            <div className="w-[0.8vw] h-[0.8vw] rounded-full bg-[#00D4AA]" />
            <p className="font-body text-[1.1vw] text-[#C8D6E5]/60">Allio (core hub)</p>
          </div>
          <div className="flex items-center gap-[0.8vw]">
            <div className="w-[0.8vw] h-[0.8vw] rounded-full bg-[#3B9FDD]" />
            <p className="font-body text-[1.1vw] text-[#C8D6E5]/60">PMA Filing Manager (jump-out)</p>
          </div>
          <div className="flex items-center gap-[0.8vw]">
            <div className="w-[0.8vw] h-[0.8vw] rounded-full bg-[#FFE44D]" />
            <p className="font-body text-[1.1vw] text-[#C8D6E5]/60">Peptide Console (jump-out)</p>
          </div>
        </div>
      </div>
    </div>
  );
}

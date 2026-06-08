export default function MemberJourneySlide() {
  const steps = [
    {
      surface: "forgottenformula.com",
      label: "Step 1",
      title: "Join the PMA",
      desc: "Browse the shop, select a membership tier, and complete checkout. Your PMA membership agreement is signed via SignNow as part of checkout.",
      color: "#FFD700",
      tag: "WP Shop",
    },
    {
      surface: "Email",
      label: "Step 2",
      title: "Receive your welcome email",
      desc: "A welcome email arrives with your portal link. Click it to be instantly logged in to Allio — no password entry needed on this first visit.",
      color: "#C8D6E5",
      tag: "Auto sign-in",
    },
    {
      surface: "Allio",
      label: "Step 3",
      title: "Explore your dashboard",
      desc: "Your Allio home shows your protocol status, assigned doctor, and access to training content. Support agents (DIANE, DR-TRIAGE) are available in the Support Hub.",
      color: "#00D4AA",
      tag: "Core Hub",
    },
    {
      surface: "Allio",
      label: "Step 4",
      title: "Receive your protocol",
      desc: "Your doctor submits your intake; DR. FORMULA generates a personalized 90-day 5R protocol. It appears in your Allio dashboard as a Google Slides presentation.",
      color: "#00D4AA",
      tag: "Core Hub",
    },
    {
      surface: "Peptide Console",
      label: "Step 5",
      title: "Dive deeper (optional)",
      desc: "From your Allio dashboard, click \"Open Peptide Console\" to consult PARACELSUS about any peptide or bioregulator in your protocol — zero re-login.",
      color: "#FFE44D",
      tag: "Jump-Out ↗",
    },
  ];

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0F1D30]">
      <div className="absolute inset-0 [background:radial-gradient(ellipse_at_20%_60%,rgba(0,212,170,0.06),transparent_50%)]" />

      <div className="relative flex flex-col h-full px-[7vw] py-[6vh]">
        <div className="mb-[3vh]">
          <p className="font-body text-[1.5vw] tracking-[0.2em] text-[#FFD700] uppercase mb-[1.5vh]">
            Member Journey
          </p>
          <h2 className="font-display text-[3.5vw] leading-[1.05] text-[#F0F4F8]">
            Day 1 as a Member
          </h2>
          <p className="font-body text-[1.5vw] text-[#C8D6E5]/55 mt-[1vh]">
            From first visit to active protocol — everything that happens and where
          </p>
        </div>

        <div className="flex-1 flex gap-[1vw] items-stretch">
          {steps.map((step, i) => (
            <div key={i} className="flex-1 flex flex-col gap-[1vh]">
              <div
                className="flex-1 rounded-[0.8vw] p-[1.8vw] flex flex-col"
                style={{
                  background: `linear-gradient(to bottom, ${step.color}14, ${step.color}05)`,
                  border: `1px solid ${step.color}30`,
                }}
              >
                <div className="flex justify-between items-start mb-[1vh]">
                  <span
                    className="font-body text-[1vw] font-bold uppercase tracking-wider"
                    style={{ color: step.color }}
                  >
                    {step.label}
                  </span>
                  <span
                    className="font-body text-[0.85vw] px-[0.6vw] py-[0.2vh] rounded-full border"
                    style={{ color: step.color, borderColor: `${step.color}40`, background: `${step.color}10` }}
                  >
                    {step.tag}
                  </span>
                </div>

                <h3 className="font-body text-[1.4vw] font-bold text-[#F0F4F8] mb-[1vh]">{step.title}</h3>
                <p className="font-body text-[1.1vw] text-[#C8D6E5]/60 leading-relaxed flex-1">{step.desc}</p>

                <div
                  className="mt-[1.5vh] text-[0.9vw] font-body text-[#C8D6E5]/40 uppercase tracking-wider"
                >
                  {step.surface}
                </div>
              </div>

              {i < steps.length - 1 && (
                <div className="flex justify-end pr-[-0.5vw]">
                  <span className="text-[#2A4F7A]/50 text-[1.5vw]" />
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="mt-[2vh] bg-[#1E3A5F]/30 border border-[#2A4F7A]/20 rounded-[0.8vw] p-[1.5vw] text-center">
          <p className="font-body text-[1.3vw] text-[#C8D6E5]/65">
            Members log in once. Every surface — Allio, Peptide Console — opens with your identity already active.
          </p>
        </div>
      </div>
    </div>
  );
}

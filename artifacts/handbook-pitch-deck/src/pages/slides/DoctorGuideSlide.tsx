export default function DoctorGuideSlide() {
  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0F1D30]">
      <div className="absolute inset-0 bg-gradient-to-bl from-[#2A4F7A]/8 via-transparent to-transparent" />
      <div className="absolute right-0 top-[10vh] w-[3px] h-[80vh] bg-gradient-to-b from-transparent via-[#FFD700]/30 to-transparent" />

      <div className="relative flex h-full px-[7vw] py-[7vh]">
        <div className="w-[45%] flex flex-col justify-center pr-[3vw]">
          <p className="font-body text-[1.5vw] tracking-[0.2em] text-[#FFD700] uppercase mb-[2vh]">
            Doctor Journey
          </p>
          <h2 className="font-display text-[3.5vw] leading-[1.05] text-[#F0F4F8] mb-[3vh]">
            Day 1 as a Network Physician
          </h2>
          <p className="font-body text-[1.5vw] text-[#C8D6E5]/65 leading-relaxed mb-[2.5vh]">
            Doctors are recruited via forgottenformula.com and land in Allio with a full clinical infrastructure waiting — AI protocol tools, diagnostic intelligence, and direct access to the PMA Filing Manager for paperwork.
          </p>
          <div className="bg-[#1E3A5F]/40 border border-[#FFD700]/25 rounded-[0.8vw] p-[2vw]">
            <p className="font-body text-[1.3vw] font-bold text-[#FFD700] mb-[1.5vh]">Your surfaces at a glance</p>
            <div className="space-y-[1vh]">
              <div className="flex gap-[1vw]">
                <span className="text-[#FFD700] text-[1.2vw]">→</span>
                <div>
                  <p className="font-body text-[1.2vw] text-[#F0F4F8]">forgottenformula.com</p>
                  <p className="font-body text-[1.1vw] text-[#C8D6E5]/55">Application & portal invite</p>
                </div>
              </div>
              <div className="flex gap-[1vw]">
                <span className="text-[#00D4AA] text-[1.2vw]">→</span>
                <div>
                  <p className="font-body text-[1.2vw] text-[#F0F4F8]">Allio — Doctor Dashboard</p>
                  <p className="font-body text-[1.1vw] text-[#C8D6E5]/55">Protocols, training, member management</p>
                </div>
              </div>
              <div className="flex gap-[1vw]">
                <span className="text-[#3B9FDD] text-[1.2vw]">→</span>
                <div>
                  <p className="font-body text-[1.2vw] text-[#F0F4F8]">PMA Filing Manager ↗</p>
                  <p className="font-body text-[1.1vw] text-[#C8D6E5]/55">PMA paperwork & state addendums (jump-out)</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="w-[55%] flex flex-col justify-center gap-[2vh] pl-[3vw]">
          {[
            {
              num: "1",
              title: "Apply at forgottenformula.com",
              body: "Submit a doctor application on the WordPress shop. Once approved, a secure portal invite is emailed automatically.",
              color: "#FFD700",
              surface: "forgottenformula.com",
            },
            {
              num: "2",
              title: "Accept invite → auto sign-in to Allio",
              body: "Click the invite link and land directly in the Allio Doctor Dashboard — already authenticated, role applied, no password screen.",
              color: "#00D4AA",
              surface: "Allio",
            },
            {
              num: "3",
              title: "Complete doctor onboarding",
              body: "Work through the FF PMA 2026 Protocol training modules. PROMETHEUS and HELIX provide research context; DR. FORMULA AI demonstrates protocol generation.",
              color: "#00D4AA",
              surface: "Allio",
            },
            {
              num: "4",
              title: "File PMA paperwork — no second login",
              body: "When state addendums or PMA filings are needed, click the Filing Manager button inside Allio. The jump-out app opens in a new tab with your identity pre-loaded.",
              color: "#3B9FDD",
              surface: "PMA Filing Manager ↗",
            },
            {
              num: "5",
              title: "Start treating members",
              body: "Submit member intakes via the Protocol Assembly page in Allio. DR. FORMULA generates a full 90-day 5R protocol in under 60 seconds.",
              color: "#00D4AA",
              surface: "Allio",
            },
          ].map((step, i) => (
            <div
              key={i}
              className="flex items-start gap-[1.5vw] rounded-[0.8vw] p-[1.5vw]"
              style={{ background: `${step.color}0D`, border: `1px solid ${step.color}25` }}
            >
              <div
                className="w-[2.6vw] h-[2.6vw] rounded-full flex items-center justify-center shrink-0 font-display text-[1.3vw]"
                style={{ background: `${step.color}20`, border: `1px solid ${step.color}40`, color: step.color }}
              >
                {step.num}
              </div>
              <div className="flex-1">
                <div className="flex items-baseline gap-[1.5vw]">
                  <h4 className="font-body text-[1.3vw] font-bold text-[#F0F4F8]">{step.title}</h4>
                  <span className="font-body text-[0.85vw] text-[#C8D6E5]/40 uppercase tracking-wider shrink-0">{step.surface}</span>
                </div>
                <p className="font-body text-[1.1vw] text-[#C8D6E5]/60 leading-relaxed mt-[0.4vh]">{step.body}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

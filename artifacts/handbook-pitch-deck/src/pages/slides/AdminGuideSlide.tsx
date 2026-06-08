export default function AdminGuideSlide() {
  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0F1D30]">
      <div className="absolute inset-0 bg-gradient-to-tr from-[#1E3A5F]/15 via-transparent to-[#FFD700]/3" />

      <div className="relative flex h-full px-[7vw] py-[7vh]">
        <div className="w-[45%] flex flex-col justify-center pr-[3vw]">
          <p className="font-body text-[1.5vw] tracking-[0.2em] text-[#FFD700] uppercase mb-[2vh]">
            Clinic Operator Journey
          </p>
          <h2 className="font-display text-[3.5vw] leading-[1.05] text-[#F0F4F8] mb-[3vh]">
            Day 1 as a Clinic Operator
          </h2>
          <p className="font-body text-[1.5vw] text-[#C8D6E5]/65 leading-relaxed mb-[2.5vh]">
            Clinics register via forgottenformula.com and receive a portal invite that opens the Allio Clinic Admin panel — pre-configured with staff tools, member scheduling, and product catalog access. PMA paperwork is handled through the Filing Manager jump-out.
          </p>
          <div className="bg-[#1E3A5F]/40 border border-[#FFD700]/25 rounded-[0.8vw] p-[2vw]">
            <p className="font-body text-[1.3vw] font-bold text-[#FFD700] mb-[1.5vh]">Your surfaces at a glance</p>
            <div className="space-y-[1vh]">
              <div className="flex gap-[1vw]">
                <span className="text-[#FFD700] text-[1.2vw]">→</span>
                <div>
                  <p className="font-body text-[1.2vw] text-[#F0F4F8]">forgottenformula.com</p>
                  <p className="font-body text-[1.1vw] text-[#C8D6E5]/55">Registration, ownership verification & invite</p>
                </div>
              </div>
              <div className="flex gap-[1vw]">
                <span className="text-[#00D4AA] text-[1.2vw]">→</span>
                <div>
                  <p className="font-body text-[1.2vw] text-[#F0F4F8]">Allio — Clinic Admin Panel</p>
                  <p className="font-body text-[1.1vw] text-[#C8D6E5]/55">Staff, members, scheduling, reporting</p>
                </div>
              </div>
              <div className="flex gap-[1vw]">
                <span className="text-[#3B9FDD] text-[1.2vw]">→</span>
                <div>
                  <p className="font-body text-[1.2vw] text-[#F0F4F8]">PMA Filing Manager ↗</p>
                  <p className="font-body text-[1.1vw] text-[#C8D6E5]/55">Clinic PMA documents (jump-out)</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="w-[55%] flex flex-col justify-center gap-[2vh] pl-[3vw]">
          {[
            {
              num: "1",
              title: "Register clinic at forgottenformula.com",
              body: "Complete the clinic registration form on the WordPress shop. Ownership is verified before a portal invite code is issued.",
              color: "#FFD700",
              surface: "forgottenformula.com",
            },
            {
              num: "2",
              title: "Accept invite → Allio Clinic Admin",
              body: "Click the invite link in your email. Allio opens with the Clinic Admin panel — already authenticated, already associated to your clinic's account.",
              color: "#00D4AA",
              surface: "Allio",
            },
            {
              num: "3",
              title: "Add doctors & staff",
              body: "Invite network doctors to your clinic from the Admin panel. Staff roles are configured here; each invitation triggers its own Allio onboarding flow.",
              color: "#00D4AA",
              surface: "Allio",
            },
            {
              num: "4",
              title: "File clinic PMA documents — no second login",
              body: "Navigate to PMA Filings in your Allio panel and click Open Filing Manager. The jump-out app launches pre-authenticated so you can file addendums and clinic agreements immediately.",
              color: "#3B9FDD",
              surface: "PMA Filing Manager ↗",
            },
            {
              num: "5",
              title: "Run daily operations in Allio",
              body: "Member onboarding, appointment scheduling, product orders, and protocol analytics all live in the Allio Clinic Admin panel. ALLIO automates the paperwork; you focus on patient care.",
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

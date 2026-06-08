export default function DistributorJourneySlide() {
  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0F1D30]">
      <div className="absolute inset-0 bg-gradient-to-tr from-[#FFD700]/5 via-transparent to-[#1E3A5F]/10" />

      <div className="relative flex h-full px-[7vw] py-[7vh]">
        <div className="w-[44%] flex flex-col justify-center pr-[4vw]">
          <p className="font-body text-[1.5vw] tracking-[0.2em] text-[#FFD700] uppercase mb-[2vh]">
            Distributor Journey
          </p>
          <h2 className="font-display text-[3.5vw] leading-[1.05] text-[#F0F4F8] mb-[3vh]">
            Day 1 as a Distributor
          </h2>
          <p className="font-body text-[1.6vw] text-[#C8D6E5]/65 leading-relaxed mb-[2.5vh]">
            Distributors are approved through the WordPress shop and land in Allio with a dedicated portal view that surfaces product catalog, commission tracking, and customer management — all in one place.
          </p>
          <div className="bg-[#1E3A5F]/40 border border-[#FFD700]/25 rounded-[0.8vw] p-[2vw]">
            <p className="font-body text-[1.3vw] font-bold text-[#FFD700] mb-[1.5vh]">Your surfaces at a glance</p>
            <div className="space-y-[1vh]">
              <div className="flex items-start gap-[1vw]">
                <span className="font-body text-[1.2vw] text-[#FFD700] mt-[0.1vh]">→</span>
                <div>
                  <p className="font-body text-[1.2vw] text-[#F0F4F8]">forgottenformula.com</p>
                  <p className="font-body text-[1.1vw] text-[#C8D6E5]/55">Application, approval, and product checkout</p>
                </div>
              </div>
              <div className="flex items-start gap-[1vw]">
                <span className="font-body text-[1.2vw] text-[#00D4AA] mt-[0.1vh]">→</span>
                <div>
                  <p className="font-body text-[1.2vw] text-[#F0F4F8]">Allio — Distributor Portal</p>
                  <p className="font-body text-[1.1vw] text-[#C8D6E5]/55">Training, catalog, commissions, customer referrals</p>
                </div>
              </div>
              <div className="flex items-start gap-[1vw]">
                <span className="font-body text-[1.2vw] text-[#3B9FDD] mt-[0.1vh]">→</span>
                <div>
                  <p className="font-body text-[1.2vw] text-[#F0F4F8]">PMA Filing Manager ↗</p>
                  <p className="font-body text-[1.1vw] text-[#C8D6E5]/55">Distributor agreements (jump-out, auto sign-in)</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="w-[56%] flex flex-col justify-center pl-[2vw] gap-[2vh]">
          {[
            {
              num: "1",
              title: "Apply at forgottenformula.com",
              body: "Complete the distributor application on the WordPress shop. Upon approval, a portal invite email is sent automatically.",
              surface: "forgottenformula.com",
              color: "#FFD700",
            },
            {
              num: "2",
              title: "Accept invite → auto sign-in to Allio",
              body: "Click the invite link in your email. Your Allio Distributor Portal opens already logged in, pre-configured with your product catalog access and commission structure.",
              surface: "Allio",
              color: "#00D4AA",
            },
            {
              num: "3",
              title: "Complete onboarding training",
              body: "Work through the Distributor certification modules inside Allio. Agents HERMES and MUSE provide product education, pitch support, and marketing assets.",
              surface: "Allio",
              color: "#00D4AA",
            },
            {
              num: "4",
              title: "Sign agreements — no second login",
              body: "When Allio prompts for distributor agreements, click the PMA Filing Manager button. The app opens in a new tab with your identity active — sign and return.",
              surface: "PMA Filing Manager ↗",
              color: "#3B9FDD",
            },
            {
              num: "5",
              title: "Start referring customers",
              body: "Share your referral link back to forgottenformula.com. New member purchases are tracked to your account in Allio. Commissions update in real time.",
              surface: "forgottenformula.com + Allio",
              color: "#FFD700",
            },
          ].map((step, i) => (
            <div
              key={i}
              className="flex items-start gap-[1.5vw] rounded-[0.8vw] p-[1.5vw]"
              style={{ background: `${step.color}0D`, border: `1px solid ${step.color}25` }}
            >
              <div
                className="w-[2.8vw] h-[2.8vw] rounded-full flex items-center justify-center shrink-0 font-display text-[1.4vw]"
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

export default function EcosystemMapSlide() {
  return (
    <div className="relative w-screen h-screen overflow-hidden bg-gradient-to-br from-[#0F1D30] via-[#1E3A5F] to-[#0F1D30]">
      <div className="absolute inset-0 [background:radial-gradient(ellipse_at_50%_50%,rgba(0,212,170,0.08),transparent_60%)]" />

      <div className="relative flex flex-col h-full px-[7vw] py-[6vh]">
        <div className="text-center mb-[4vh]">
          <p className="font-body text-[1.5vw] tracking-[0.2em] text-[#FFD700] uppercase mb-[1.5vh]">
            Federated Ecosystem
          </p>
          <h2 className="font-display text-[3.5vw] leading-[1.05] text-[#F0F4F8]">
            One Ecosystem, Four Surfaces
          </h2>
          <p className="font-body text-[1.6vw] text-[#C8D6E5]/60 mt-[1.5vh]">
            Identity flows seamlessly — sign in once, move freely
          </p>
        </div>

        <div className="flex-1 flex items-center justify-center">
          <div className="w-full flex items-center justify-between gap-[1vw]">

            <div className="flex flex-col items-center gap-[1.5vh] w-[20%]">
              <div className="w-full bg-gradient-to-b from-[#FFD700]/20 to-[#FFD700]/5 border-2 border-[#FFD700]/50 rounded-[1vw] p-[2vw] text-center relative">
                <div className="absolute -top-[1.2vh] left-1/2 -translate-x-1/2 bg-[#FFD700] text-[#0F1D30] text-[0.9vw] font-bold px-[1vw] py-[0.3vh] rounded-full whitespace-nowrap">
                  ENTRY POINT
                </div>
                <p className="font-body text-[1vw] text-[#FFD700] tracking-widest uppercase mt-[0.5vh] mb-[0.5vh]">forgottenformula.com</p>
                <h3 className="font-display text-[1.8vw] text-[#F0F4F8] mb-[1vh]">WP Shop</h3>
                <div className="space-y-[0.5vh]">
                  <p className="font-body text-[1.1vw] text-[#C8D6E5]/70">• Membership sign-up</p>
                  <p className="font-body text-[1.1vw] text-[#C8D6E5]/70">• Product checkout</p>
                  <p className="font-body text-[1.1vw] text-[#C8D6E5]/70">• Role assignment</p>
                  <p className="font-body text-[1.1vw] text-[#C8D6E5]/70">• Identity creation</p>
                </div>
              </div>
            </div>

            <div className="flex flex-col items-center gap-[0.8vh]">
              <div className="flex flex-col items-center">
                <div className="h-[2px] w-[5vw] bg-gradient-to-r from-[#FFD700]/60 to-[#00D4AA]/60" />
                <div className="bg-[#00D4AA]/20 border border-[#00D4AA]/40 rounded-full px-[1vw] py-[0.4vh] my-[0.5vh]">
                  <p className="font-body text-[1vw] text-[#00D4AA] font-bold whitespace-nowrap">auto sign-in →</p>
                </div>
                <div className="h-[2px] w-[5vw] bg-gradient-to-r from-[#00D4AA]/60 to-[#FFD700]/60" />
              </div>
            </div>

            <div className="flex flex-col items-center gap-[1.5vh] w-[26%]">
              <div className="w-full bg-gradient-to-b from-[#00D4AA]/20 to-[#00D4AA]/5 border-2 border-[#00D4AA]/60 rounded-[1vw] p-[2vw] text-center relative">
                <div className="absolute -top-[1.2vh] left-1/2 -translate-x-1/2 bg-[#00D4AA] text-[#0F1D30] text-[0.9vw] font-bold px-[1vw] py-[0.3vh] rounded-full whitespace-nowrap">
                  CORE HUB
                </div>
                <p className="font-body text-[1vw] text-[#00D4AA] tracking-widest uppercase mt-[0.5vh] mb-[0.5vh]">Allio</p>
                <h3 className="font-display text-[1.8vw] text-[#F0F4F8] mb-[1vh]">Training + Treatment</h3>
                <div className="space-y-[0.5vh]">
                  <p className="font-body text-[1.1vw] text-[#C8D6E5]/70">• Protocol generation</p>
                  <p className="font-body text-[1.1vw] text-[#C8D6E5]/70">• 47-agent AI network</p>
                  <p className="font-body text-[1.1vw] text-[#C8D6E5]/70">• Member & doctor tools</p>
                  <p className="font-body text-[1.1vw] text-[#C8D6E5]/70">• Clinic administration</p>
                  <p className="font-body text-[1.1vw] text-[#C8D6E5]/70">• Trustee dashboard</p>
                </div>
              </div>
            </div>

            <div className="flex flex-col items-center justify-around h-[40vh] gap-[2vh]">
              <div className="flex items-center">
                <div className="flex flex-col items-center">
                  <div className="h-[2px] w-[4vw] bg-gradient-to-r from-[#00D4AA]/60 to-[#3B6FA0]/60" />
                  <div className="bg-[#3B6FA0]/20 border border-[#3B6FA0]/40 rounded-full px-[0.8vw] py-[0.3vh] my-[0.4vh]">
                    <p className="font-body text-[0.9vw] text-[#3B9FDD] font-bold whitespace-nowrap">jump-out →</p>
                  </div>
                </div>
              </div>
              <div className="flex items-center">
                <div className="flex flex-col items-center">
                  <div className="h-[2px] w-[4vw] bg-gradient-to-r from-[#00D4AA]/60 to-[#FFD700]/60" />
                  <div className="bg-[#FFD700]/10 border border-[#FFD700]/30 rounded-full px-[0.8vw] py-[0.3vh] my-[0.4vh]">
                    <p className="font-body text-[0.9vw] text-[#FFD700] font-bold whitespace-nowrap">jump-out →</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-[3vh] w-[20%]">
              <div className="w-full bg-gradient-to-b from-[#3B6FA0]/20 to-[#3B6FA0]/5 border border-[#3B6FA0]/40 rounded-[1vw] p-[1.8vw] text-center">
                <p className="font-body text-[0.9vw] text-[#3B9FDD] tracking-widest uppercase mb-[0.5vh]">Jump-Out App</p>
                <h3 className="font-display text-[1.5vw] text-[#F0F4F8] mb-[0.8vh]">PMA Filing Manager</h3>
                <div className="space-y-[0.4vh]">
                  <p className="font-body text-[1vw] text-[#C8D6E5]/65">• State addendums</p>
                  <p className="font-body text-[1vw] text-[#C8D6E5]/65">• PMA paperwork</p>
                  <p className="font-body text-[1vw] text-[#C8D6E5]/65">• Member agreements</p>
                </div>
              </div>

              <div className="w-full bg-gradient-to-b from-[#FFD700]/10 to-[#FFD700]/3 border border-[#FFD700]/30 rounded-[1vw] p-[1.8vw] text-center">
                <p className="font-body text-[0.9vw] text-[#FFD700] tracking-widest uppercase mb-[0.5vh]">Jump-Out App</p>
                <h3 className="font-display text-[1.5vw] text-[#F0F4F8] mb-[0.8vh]">Peptide Console</h3>
                <div className="space-y-[0.4vh]">
                  <p className="font-body text-[1vw] text-[#C8D6E5]/65">• Peptide research</p>
                  <p className="font-body text-[1vw] text-[#C8D6E5]/65">• Stacking protocols</p>
                  <p className="font-body text-[1vw] text-[#C8D6E5]/65">• PARACELSUS AI</p>
                </div>
              </div>
            </div>

          </div>
        </div>

        <div className="mt-[2vh] bg-[#1E3A5F]/30 border border-[#00D4AA]/20 rounded-[0.8vw] p-[1.5vw] text-center">
          <p className="font-body text-[1.3vw] text-[#C8D6E5]/70">
            All jump-outs open with your existing identity — no second login required. Your role follows you across every surface.
          </p>
        </div>
      </div>
    </div>
  );
}

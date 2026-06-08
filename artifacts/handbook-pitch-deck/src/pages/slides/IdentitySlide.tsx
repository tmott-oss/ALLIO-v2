export default function IdentitySlide() {
  return (
    <div className="relative w-screen h-screen overflow-hidden bg-gradient-to-b from-[#0F1D30] via-[#1E3A5F]/40 to-[#0F1D30]">
      <div className="absolute inset-0 [background:radial-gradient(ellipse_at_30%_50%,rgba(0,212,170,0.12),transparent_50%)]" />

      <div className="relative flex h-full px-[7vw] py-[7vh]">
        <div className="w-[45%] flex flex-col justify-center pr-[4vw]">
          <p className="font-body text-[1.5vw] tracking-[0.2em] text-[#FFD700] uppercase mb-[2vh]">
            Single Sign-On
          </p>
          <h2 className="font-display text-[3.5vw] leading-[1.05] text-[#F0F4F8] mb-[3vh]">
            How Your Identity Works
          </h2>
          <p className="font-body text-[1.6vw] text-[#C8D6E5]/65 leading-relaxed mb-[3vh]">
            You log in <span className="text-[#00D4AA] font-semibold">once</span> — at forgottenformula.com. Your membership, role, and permissions are encoded into a secure identity token that travels with you to every surface in the ecosystem.
          </p>
          <p className="font-body text-[1.5vw] text-[#C8D6E5]/55 leading-relaxed">
            When Allio launches a jump-out app — PMA Filing Manager, Peptide Console — it passes your token automatically. You land already authenticated. No passwords, no second login, no confusion.
          </p>

          <div className="mt-[4vh] bg-[#1E3A5F]/40 border border-[#00D4AA]/30 rounded-[0.8vw] p-[2vw]">
            <p className="font-body text-[1.4vw] text-[#00D4AA] font-semibold mb-[1vh]">What your token carries</p>
            <div className="grid grid-cols-2 gap-x-[2vw] gap-y-[0.8vh]">
              <p className="font-body text-[1.2vw] text-[#C8D6E5]/70">✓ Your user ID</p>
              <p className="font-body text-[1.2vw] text-[#C8D6E5]/70">✓ Your role</p>
              <p className="font-body text-[1.2vw] text-[#C8D6E5]/70">✓ Membership status</p>
              <p className="font-body text-[1.2vw] text-[#C8D6E5]/70">✓ Clinic affiliation</p>
              <p className="font-body text-[1.2vw] text-[#C8D6E5]/70">✓ Agreement status</p>
              <p className="font-body text-[1.2vw] text-[#C8D6E5]/70">✓ Access permissions</p>
            </div>
          </div>
        </div>

        <div className="w-[55%] flex flex-col justify-center pl-[2vw]">
          <div className="flex flex-col gap-[2.5vh]">

            <div className="flex items-center gap-[2vw]">
              <div className="w-[4vw] h-[4vw] rounded-full bg-gradient-to-br from-[#FFD700]/30 to-[#FFD700]/10 border-2 border-[#FFD700]/50 flex items-center justify-center shrink-0">
                <span className="font-display text-[1.8vw] text-[#FFD700]">1</span>
              </div>
              <div className="flex-1 bg-[#FFD700]/10 border border-[#FFD700]/30 rounded-[0.8vw] p-[1.8vw]">
                <p className="font-body text-[1.3vw] font-bold text-[#FFD700] mb-[0.5vh]">Sign up at forgottenformula.com</p>
                <p className="font-body text-[1.2vw] text-[#C8D6E5]/65">Create your account, complete checkout or role application. Your identity is issued here and only here.</p>
              </div>
            </div>

            <div className="flex items-center gap-[2vw] pl-[2vw]">
              <div className="w-[0.2vw] h-[3vh] bg-[#00D4AA]/30 ml-[1.9vw]" />
            </div>

            <div className="flex items-center gap-[2vw]">
              <div className="w-[4vw] h-[4vw] rounded-full bg-gradient-to-br from-[#00D4AA]/30 to-[#00D4AA]/10 border-2 border-[#00D4AA]/50 flex items-center justify-center shrink-0">
                <span className="font-display text-[1.8vw] text-[#00D4AA]">2</span>
              </div>
              <div className="flex-1 bg-[#00D4AA]/10 border border-[#00D4AA]/30 rounded-[0.8vw] p-[1.8vw]">
                <p className="font-body text-[1.3vw] font-bold text-[#00D4AA] mb-[0.5vh]">Auto sign-in to Allio</p>
                <p className="font-body text-[1.2vw] text-[#C8D6E5]/65">After purchase or invite acceptance, your browser is redirected to Allio and automatically logged in. Your dashboard is role-tailored from the first screen.</p>
              </div>
            </div>

            <div className="flex items-center gap-[2vw] pl-[2vw]">
              <div className="w-[0.2vw] h-[3vh] bg-[#3B9FDD]/30 ml-[1.9vw]" />
            </div>

            <div className="flex items-center gap-[2vw]">
              <div className="w-[4vw] h-[4vw] rounded-full bg-gradient-to-br from-[#3B9FDD]/30 to-[#3B9FDD]/10 border-2 border-[#3B9FDD]/50 flex items-center justify-center shrink-0">
                <span className="font-display text-[1.8vw] text-[#3B9FDD]">3</span>
              </div>
              <div className="flex-1 bg-[#3B6FA0]/10 border border-[#3B6FA0]/30 rounded-[0.8vw] p-[1.8vw]">
                <p className="font-body text-[1.3vw] font-bold text-[#3B9FDD] mb-[0.5vh]">Jump out — still you</p>
                <p className="font-body text-[1.2vw] text-[#C8D6E5]/65">Click a jump-out button inside Allio. The app opens in a new tab with your token pre-loaded. You arrive as yourself — no login screen, no friction.</p>
              </div>
            </div>

          </div>
        </div>
      </div>
    </div>
  );
}

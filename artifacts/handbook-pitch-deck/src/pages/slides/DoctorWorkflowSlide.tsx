export default function DoctorWorkflowSlide() {
  return (
    <div className="relative w-screen h-screen overflow-hidden bg-gradient-to-br from-[#0F1D30] to-[#1E3A5F]">
      <div className="absolute inset-0 [background:radial-gradient(ellipse_at_30%_70%,rgba(212,168,67,0.05),transparent_50%)]" />

      <div className="relative flex flex-col h-full px-[7vw] py-[7vh]">
        <div className="mb-[4vh]">
          <p className="font-body text-[1.5vw] tracking-[0.2em] text-[#FFD700] uppercase mb-[1.5vh]">
            Doctor's Workflow — Inside Allio
          </p>
          <h2 className="font-display text-[3.5vw] leading-[1.05] text-[#F0F4F8]">
            From Member Intake to Protocol Delivery
          </h2>
        </div>

        <div className="flex-1 flex items-center">
          <div className="w-full flex gap-[0.8vw]">
            <div className="flex-1 relative">
              <div className="bg-gradient-to-b from-[#FFD700]/15 to-[#FFD700]/5 border border-[#FFD700]/25 rounded-[1vw] p-[1.6vw] h-full">
                <div className="font-body text-[1.1vw] font-bold text-[#FFD700] mb-[0.8vh]">Step 1</div>
                <h4 className="font-body text-[1.3vw] font-bold text-[#F0F4F8] mb-[0.8vh]">Consult</h4>
                <p className="font-body text-[1.1vw] text-[#C8D6E5]/60 leading-relaxed">Evaluate member, review history, upload blood work for Vision AI analysis, and document chief complaints.</p>
                <div className="mt-[1.5vh] pt-[1.5vh] border-t border-[#FFD700]/15">
                  <p className="font-body text-[0.9vw] text-[#FFD700]/60 uppercase tracking-wider">Allio</p>
                </div>
              </div>
            </div>

            <div className="flex items-center">
              <span className="text-[1.5vw] text-[#2A4F7A]/50">→</span>
            </div>

            <div className="flex-1 relative">
              <div className="bg-gradient-to-b from-[#2A4F7A]/15 to-[#2A4F7A]/5 border border-[#2A4F7A]/25 rounded-[1vw] p-[1.6vw] h-full">
                <div className="font-body text-[1.1vw] font-bold text-[#2A4F7A] mb-[0.8vh]">Step 2</div>
                <h4 className="font-body text-[1.3vw] font-bold text-[#F0F4F8] mb-[0.8vh]">File PMA Docs</h4>
                <p className="font-body text-[1.1vw] text-[#C8D6E5]/60 leading-relaxed">Open PMA Filing Manager from Allio (jump-out). File any required state addendums and verify the SignNow member agreement — no re-login.</p>
                <div className="mt-[1.5vh] pt-[1.5vh] border-t border-[#3B9FDD]/15">
                  <p className="font-body text-[0.9vw] text-[#3B9FDD]/80 uppercase tracking-wider">PMA Filing Manager ↗</p>
                </div>
              </div>
            </div>

            <div className="flex items-center">
              <span className="text-[1.5vw] text-[#2A4F7A]/50">→</span>
            </div>

            <div className="flex-1 relative">
              <div className="bg-gradient-to-b from-[#3B6FA0]/15 to-[#3B6FA0]/5 border border-[#3B6FA0]/25 rounded-[1vw] p-[1.6vw] h-full">
                <div className="font-body text-[1.1vw] font-bold text-[#3B6FA0] mb-[0.8vh]">Step 3</div>
                <h4 className="font-body text-[1.3vw] font-bold text-[#F0F4F8] mb-[0.8vh]">Submit Intake</h4>
                <p className="font-body text-[1.1vw] text-[#C8D6E5]/60 leading-relaxed">Submit intake form through the Protocol Assembly page in Allio. Agreement status is verified automatically before submission proceeds.</p>
                <div className="mt-[1.5vh] pt-[1.5vh] border-t border-[#3B6FA0]/15">
                  <p className="font-body text-[0.9vw] text-[#3B6FA0]/60 uppercase tracking-wider">Allio</p>
                </div>
              </div>
            </div>

            <div className="flex items-center">
              <span className="text-[1.5vw] text-[#2A4F7A]/50">→</span>
            </div>

            <div className="flex-1 relative">
              <div className="bg-gradient-to-b from-[#C8D6E5]/15 to-[#C8D6E5]/5 border border-[#C8D6E5]/25 rounded-[1vw] p-[1.6vw] h-full">
                <div className="font-body text-[1.1vw] font-bold text-[#C8D6E5] mb-[0.8vh]">Step 4</div>
                <h4 className="font-body text-[1.3vw] font-bold text-[#F0F4F8] mb-[0.8vh]">AI Generation</h4>
                <p className="font-body text-[1.1vw] text-[#C8D6E5]/60 leading-relaxed">DR. FORMULA generates a complete 90-day 5R protocol — products, peptides, detox plan, and daily schedule — in under 60 seconds.</p>
                <div className="mt-[1.5vh] pt-[1.5vh] border-t border-[#C8D6E5]/15">
                  <p className="font-body text-[0.9vw] text-[#C8D6E5]/60 uppercase tracking-wider">Allio</p>
                </div>
              </div>
            </div>

            <div className="flex items-center">
              <span className="text-[1.5vw] text-[#2A4F7A]/50">→</span>
            </div>

            <div className="flex-1 relative">
              <div className="bg-gradient-to-b from-[#FFD700]/15 to-[#FFD700]/5 border border-[#FFD700]/25 rounded-[1vw] p-[1.6vw] h-full">
                <div className="font-body text-[1.1vw] font-bold text-[#FFD700] mb-[0.8vh]">Step 5</div>
                <h4 className="font-body text-[1.3vw] font-bold text-[#F0F4F8] mb-[0.8vh]">Deliver & Follow Up</h4>
                <p className="font-body text-[1.1vw] text-[#C8D6E5]/60 leading-relaxed">Trustee approves in the Protocol Queue. Google Slides deck delivered to member via Drive. Schedule 90-day retest and adapt protocol.</p>
                <div className="mt-[1.5vh] pt-[1.5vh] border-t border-[#FFD700]/15">
                  <p className="font-body text-[0.9vw] text-[#FFD700]/60 uppercase tracking-wider">Allio</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-[2.5vh] flex items-center justify-center gap-[4vw]">
          <p className="font-body text-[1.2vw] text-[#C8D6E5]/50">Intake to Google Slides in under 60 seconds.</p>
          <div className="h-[2vh] w-[1px] bg-[#2A4F7A]/30" />
          <div className="flex items-center gap-[0.8vw]">
            <div className="w-[0.7vw] h-[0.7vw] rounded-full bg-[#3B9FDD]" />
            <p className="font-body text-[1.2vw] text-[#3B9FDD]/80">PMA Filing Manager opens as a jump-out — your identity travels with you.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

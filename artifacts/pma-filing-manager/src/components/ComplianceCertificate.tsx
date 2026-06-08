import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Shield, Award, Printer } from "lucide-react";
import type { Pma } from "@shared/schema";

interface ComplianceCertificateProps {
  pma: Pma;
  officerName?: string;
  officerTitle?: string;
}

export function ComplianceCertificate({ pma, officerName, officerTitle }: ComplianceCertificateProps) {
  useEffect(() => {
    document.body.setAttribute('data-has-print-certificate', 'true');
    
    return () => {
      document.body.removeAttribute('data-has-print-certificate');
    };
  }, []);

  const handlePrint = () => {
    window.print();
  };

  const formattedDate = new Date().toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  const certificateCard = (
    <Card className="border-2 border-primary/30 print:border-2 print:border-black">
      <CardContent className="p-8 text-center">
        <div className="flex justify-center mb-6">
          <div className="p-4 rounded-full bg-primary/10 print:bg-gray-100">
            <Shield className="h-16 w-16 text-primary print:text-black" />
          </div>
        </div>

        <h1 className="text-3xl font-bold mb-2 text-primary print:text-black">
          Certificate of Compliance
        </h1>
        <p className="text-lg text-muted-foreground mb-8 print:text-gray-600">
          Private Membership Association
        </p>

        <div className="space-y-6 max-w-xl mx-auto">
          <p className="text-lg">This is to certify that</p>
          
          <h2 className="text-2xl font-bold border-b-2 border-primary/30 pb-2 print:border-black">
            {pma.name}
          </h2>

          <p className="text-base leading-relaxed">
            is a duly established Divisional Private Membership Association operating under the 
            constitutional protections and structure of <strong>Forgotten Formula PMA</strong>, 
            and has completed all required filing steps for compliance.
          </p>

          <div className="grid grid-cols-2 gap-4 text-left border rounded-lg p-4 bg-muted/30 print:bg-gray-50">
            <div>
              <p className="text-sm text-muted-foreground print:text-gray-600">State of Operation</p>
              <p className="font-semibold">{pma.state}</p>
            </div>
            {pma.city && (
              <div>
                <p className="text-sm text-muted-foreground print:text-gray-600">City</p>
                <p className="font-semibold">{pma.city}</p>
              </div>
            )}
            {pma.ein && (
              <div>
                <p className="text-sm text-muted-foreground print:text-gray-600">EIN</p>
                <p className="font-semibold">{pma.ein}</p>
              </div>
            )}
            <div>
              <p className="text-sm text-muted-foreground print:text-gray-600">Entity Type</p>
              <p className="font-semibold">{pma.entityType || "Unincorporated Association"}</p>
            </div>
          </div>

          <div className="flex items-center justify-center gap-2 text-green-600 print:text-black">
            <Award className="w-6 h-6" />
            <span className="font-semibold">Fully Compliant</span>
          </div>

          <p className="text-sm text-muted-foreground print:text-gray-600">
            This certificate confirms that all constitutional documents have been prepared and 
            the necessary federal identification has been obtained.
          </p>

          <div className="grid grid-cols-2 gap-8 pt-8 mt-8 border-t">
            <div className="text-center">
              <div className="border-b border-black w-full mb-2 h-8" />
              <p className="font-semibold">Michael Blake</p>
              <p className="text-sm text-muted-foreground print:text-gray-600">Trustee, Forgotten Formula PMA</p>
            </div>
            <div className="text-center">
              <div className="border-b border-black w-full mb-2 h-8" />
              <p className="font-semibold">{officerName || "Principal Officer"}</p>
              <p className="text-sm text-muted-foreground print:text-gray-600">{officerTitle || "Trustee"}, {pma.name}</p>
            </div>
          </div>

          <p className="text-sm text-muted-foreground pt-4 print:text-gray-600">
            Issued on {formattedDate}
          </p>
        </div>

        <div className="mt-8 pt-4 border-t text-xs text-muted-foreground print:text-gray-600">
          <p>
            This certificate is issued by Forgotten Formula PMA and serves as documentation of 
            the divisional PMA's compliance status within the network.
          </p>
        </div>
      </CardContent>
    </Card>
  );

  const printRoot = document.getElementById('print-root');

  return (
    <>
      <div className="space-y-4">
        <div className="flex justify-end gap-2">
          <Button onClick={handlePrint} variant="outline" size="sm" data-testid="button-print-certificate">
            <Printer className="w-4 h-4 mr-2" />
            Print Certificate
          </Button>
        </div>
        {certificateCard}
      </div>

      {printRoot && createPortal(
        <div className="print-certificate">
          {certificateCard}
        </div>,
        printRoot
      )}
    </>
  );
}

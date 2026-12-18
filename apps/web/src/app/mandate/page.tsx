import type { Metadata } from "next";
import { REALTY_MANDATE } from "@kiataker/contracts";
import { ContentPage } from "@/components/content-page";
import { LegalBody } from "@/components/legal-text";

export const metadata: Metadata = { title: "Kiataker Realty Mandate | Kiataker" };

/**
 * The KIATAKER REALTY LTD Realty Mandate. Separate from the Terms of Use: accepted at the last
 * step of adding each tenancy, or of a letting. The chat shows the same text.
 */
export default function MandatePage() {
  return (
    <ContentPage title="Kiataker Realty Mandate" intro={`Version ${REALTY_MANDATE.version}. Between the landlord and KIATAKER REALTY LTD, accepted separately for each tenancy or letting.`}>
      <div style={{ fontSize: 15.5 }}>
        <LegalBody text={REALTY_MANDATE.preamble} />
        {REALTY_MANDATE.sections.map((s) => (
          <div key={s.heading} style={{ marginBottom: 26 }}>
            <h2 style={{ fontSize: 20, marginBottom: 8 }}>{s.heading}</h2>
            <LegalBody text={s.body} />
          </div>
        ))}
      </div>
    </ContentPage>
  );
}

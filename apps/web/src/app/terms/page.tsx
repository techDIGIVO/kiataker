import type { Metadata } from "next";
import { TERMS_OF_USE } from "@kiataker/contracts";
import { ContentPage } from "@/components/content-page";
import { LegalBody } from "@/components/legal-text";

export const metadata: Metadata = { title: "Terms of Use | Kiataker" };

/** The Master Terms of Use, from the same source the chat shows for acceptance. */
export default function TermsPage() {
  return (
    <ContentPage title="Master Terms of Use" intro={`Version ${TERMS_OF_USE.version}. Accepted at the last step of adding each property. They never appoint KIATAKER REALTY LTD; the Realty Mandate is accepted separately, for each tenancy.`}>
      <div style={{ fontSize: 15.5 }}>
        <LegalBody text={TERMS_OF_USE.preamble} />
        {TERMS_OF_USE.sections.map((s) => (
          <div key={s.heading} style={{ marginBottom: 26 }}>
            <h2 style={{ fontSize: 20, marginBottom: 8 }}>{s.heading}</h2>
            <LegalBody text={s.body} />
          </div>
        ))}
        {TERMS_OF_USE.privacy && (
          <div style={{ marginBottom: 26 }}>
            <h2 style={{ fontSize: 20, marginBottom: 8 }}>Privacy summary</h2>
            <LegalBody text={TERMS_OF_USE.privacy} />
          </div>
        )}
      </div>
    </ContentPage>
  );
}

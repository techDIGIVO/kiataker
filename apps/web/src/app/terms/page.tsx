import type { Metadata } from "next";
import { TERMS_OF_USE } from "@kiataker/contracts";
import { ContentPage, Clause } from "@/components/content-page";

export const metadata: Metadata = { title: "Terms of Use | Kiataker" };

/** The same text the chat shows for acceptance (one source, so the accepted words match). */
export default function TermsPage() {
  return (
    <ContentPage title="Terms of Use" intro={TERMS_OF_USE.intro}>
      {TERMS_OF_USE.sections.map((s) => (
        <Clause key={s.heading} heading={s.heading}>{s.body}</Clause>
      ))}
    </ContentPage>
  );
}

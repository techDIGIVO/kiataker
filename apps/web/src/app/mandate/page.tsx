import type { Metadata } from "next";
import { LETTING_MANDATE } from "@kiataker/contracts";
import { ContentPage, Clause } from "@/components/content-page";

export const metadata: Metadata = { title: "Letting Mandate | Kiataker" };

/**
 * The letting Mandate (KIATAKER REALTY LTD). Separate from the Terms of Use: a landlord is asked to
 * accept it only when they ask Kiataker to find a tenant. The chat shows the same text.
 */
export default function MandatePage() {
  return (
    <ContentPage title={LETTING_MANDATE.title} intro={LETTING_MANDATE.intro}>
      {LETTING_MANDATE.sections.map((s) => (
        <Clause key={s.heading} heading={s.heading}>{s.body}</Clause>
      ))}
    </ContentPage>
  );
}

/**
 * The legal texts a landlord accepts, shared by the website pages and the chat so both show the
 * same words. The platform Terms of Use (KIA TAKER LTD) and the letting Mandate (KIATAKER REALTY
 * LTD) are separate documents with separate acceptances: creating a Property File never
 * activates a Mandate. Changing a text changes its content hash, which records a new version.
 * Draft wording, pending counsel review.
 */

export interface LegalSection {
  heading: string;
  body: string;
}

export interface LegalText {
  kind: "TERMS_OF_USE" | "MANDATE";
  title: string;
  company: string;
  intro: string;
  sections: LegalSection[];
}

export const TERMS_OF_USE: LegalText = {
  kind: "TERMS_OF_USE",
  title: "Kiataker Terms of Use",
  company: "KIA TAKER LTD",
  intro:
    "These terms govern your use of Kiataker, the platform of KIA TAKER LTD (RC 9700315). Please read them to the end. Accepting them lets you add your properties and tenancies. It does not appoint anyone to manage or let your property.",
  sections: [
    {
      heading: "1. What Kiataker does",
      body: "Kiataker helps you manage the tenancies on your properties. We keep a record of each property and tenancy as you state it, confirm the details with your tenant, remind you and your tenant of rent due dates, renewals and notices, tell you what needs your decision, and keep a dated history of every step.",
    },
    {
      heading: "2. You stay in charge",
      body: "You are the landlord named in each record and you keep every decision. Kiataker never approves a payment, a notice, a signature or a legal step for you. We prepare, remind and record; you decide.",
    },
    {
      heading: "3. Letting and property management are separate services",
      body: "Finding a tenant (letting) and bespoke property management are provided by KIATAKER REALTY LTD under a separate Mandate. You will only be asked to accept a Mandate if you request one of those services, and its scope and fees will be shown to you before you accept. Adding a property to Kiataker does not appoint KIATAKER REALTY LTD.",
    },
    {
      heading: "4. Your money",
      body: "Rent goes directly to your own bank account through a licensed payment partner. Kiataker never holds rent, a Caution Fee (security deposit under the Lagos State Tenancy Law) or any other customer money.",
    },
    {
      heading: "5. Fees",
      body: "There is no subscription, sign-up fee or charge for records. Property Files, tenancy records, tenant confirmation, standard notices and agreements, receipts and history are free. Our tenancy management fee is 5% of rent, earned only when rent is actually received. Repairs arranged through Kiataker Konnect carry a 10% service fee on the provider's work. Any other fee is shown to you before you agree to it.",
    },
    {
      heading: "6. Accurate information",
      body: "You confirm that what you tell us about your properties, tenancies and tenants is accurate, and that you have the right to act for each property you add, on the basis you choose. Kiataker records that basis. It does not determine or certify legal title.",
    },
    {
      heading: "7. Your tenants",
      body: "When you record a tenancy, we may contact the tenant to confirm the details. The tenant does not need an account and can confirm, dispute or correct only their own information.",
    },
    {
      heading: "8. Your data",
      body: "We use your information and your tenants' information only to provide the service, in line with the Nigeria Data Protection Act 2023. We do not sell personal data. You can ask us for a copy of your data or ask us to erase it, subject to records we must keep by law.",
    },
    {
      heading: "9. Records and evidence",
      body: "Records are dated and kept as evidence. Corrections are added as new entries rather than deleting what came before, so the history of each property stays complete.",
    },
    {
      heading: "10. Acceptable use",
      body: "You agree to use Kiataker lawfully and not to misrepresent a property, a tenancy or a person. We may suspend an account that is used to mislead or harm others.",
    },
    {
      heading: "11. Ending your use",
      body: "You can stop using Kiataker at any time. Fees already earned remain payable. Records already created are kept for as long as the law requires.",
    },
    {
      heading: "12. Changes and governing law",
      body: "If these terms change, we will tell you and ask you to accept the new version before you continue. These terms are governed by the laws of the Federal Republic of Nigeria.",
    },
  ],
};

export const LETTING_MANDATE: LegalText = {
  kind: "MANDATE",
  title: "Letting Mandate: KIATAKER REALTY LTD",
  company: "KIATAKER REALTY LTD",
  intro:
    "You asked Kiataker to find a tenant for your property. That service needs your authority, so it is provided by KIATAKER REALTY LTD under this Mandate. Please read it to the end. It covers only the property you chose and only the letting service below.",
  sections: [
    {
      heading: "1. What you authorise",
      body: "You appoint KIATAKER REALTY LTD to find a tenant for the property you chose: advertise it, answer enquiries, arrange viewings, collect applications and screen prospective tenants, and prepare the tenancy agreement for your approval.",
    },
    {
      heading: "2. What stays your decision",
      body: "You choose the tenant. You approve the rent, the terms and the tenancy agreement before anything is signed. KIATAKER REALTY LTD never accepts a tenant, signs, or agrees terms on your behalf without your approval.",
    },
    {
      heading: "3. Fees",
      body: "Letting fee: 5% of the first rent period's rent, earned only when a tenant you approved signs the tenancy and the first rent is received. Together with the 5% tenancy management fee, the first period costs 10% in total; later periods are 5%. There is nothing to pay if no tenant is found.",
    },
    {
      heading: "4. Money",
      body: "Rent and any Caution Fee (security deposit under the Lagos State Tenancy Law) go directly to your own bank account through a licensed payment partner. KIATAKER REALTY LTD never holds them.",
    },
    {
      heading: "5. Duration and ending",
      body: "This Mandate starts when you accept it and ends when the tenancy is signed, or earlier if you withdraw it. You can withdraw it at any time by telling us in chat; a fee is only due for a tenant you have already approved.",
    },
    {
      heading: "6. Not property management",
      body: "This Mandate does not appoint KIATAKER REALTY LTD to manage the property. Property management is a bespoke service with its own scope and fees, agreed with you separately.",
    },
  ],
};

/** The full text, in the order shown, for hashing and for channels that send plain text. */
export function legalPlainText(doc: LegalText): string {
  return [doc.title, doc.intro, ...doc.sections.map((s) => `${s.heading}\n${s.body}`)].join("\n\n");
}

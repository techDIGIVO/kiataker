/**
 * Lagos State's 20 Local Governments and 37 Local Council Development Areas, for tagging where the
 * field team meets landlords (acquisition is LG and LCDA, then CDC, then CDA: PRD §3.2). Staff may
 * still type a name that is not listed; this list only suggests.
 */
export const LAGOS_LGAS = [
  "Agege", "Ajeromi-Ifelodun", "Alimosho", "Amuwo-Odofin", "Apapa", "Badagry", "Epe", "Eti-Osa",
  "Ibeju-Lekki", "Ifako-Ijaiye", "Ikeja", "Ikorodu", "Kosofe", "Lagos Island", "Lagos Mainland",
  "Mushin", "Ojo", "Oshodi-Isolo", "Shomolu", "Surulere",
] as const;

export const LAGOS_LCDAS = [
  "Agbado/Oke-Odo", "Agboyi-Ketu", "Apapa-Iganmu", "Ayobo-Ipaja", "Badagry West", "Bariga",
  "Coker-Aguda", "Egbe-Idimu", "Ejigbo", "Eredo", "Eti-Osa East", "Iba", "Ifelodun", "Igando-Ikotun",
  "Igbogbo-Baiyeku", "Ijede", "Ikorodu North", "Ikorodu West", "Ikosi-Ejinrin", "Ikosi-Isheri",
  "Ikoyi-Obalende", "Imota", "Iru-Victoria Island", "Isolo", "Itire-Ikate", "Lagos Island East",
  "Lekki", "Mosan-Okunola", "Odi-Olowo/Ojuwoye", "Ojodu", "Ojokoro", "Olorunda", "Onigbongbo",
  "Oriade", "Orile-Agege", "Oto-Awori", "Yaba",
] as const;

/** Where a landlord was met or how they came to Kiataker (field acquisition channels). */
export const ACQUISITION_SOURCES = [
  { id: "cdc", label: "CDC meeting" },
  { id: "cda", label: "CDA meeting" },
  { id: "event", label: "Event or seminar" },
  { id: "field", label: "Field visit" },
  { id: "online", label: "Online campaign" },
  { id: "other", label: "Other" },
] as const;

/** The LCDAs carved out of each Lagos LGA, for asking the LCDA once the LGA is known (script P2.23). */
export const LAGOS_LCDAS_BY_LGA: Record<(typeof LAGOS_LGAS)[number], string[]> = {
  "Agege": ["Orile-Agege"],
  "Ajeromi-Ifelodun": ["Ifelodun"],
  "Alimosho": ["Agbado/Oke-Odo", "Ayobo-Ipaja", "Egbe-Idimu", "Igando-Ikotun", "Mosan-Okunola"],
  "Amuwo-Odofin": ["Oriade"],
  "Apapa": ["Apapa-Iganmu"],
  "Badagry": ["Badagry West", "Olorunda"],
  "Epe": ["Eredo", "Ikosi-Ejinrin"],
  "Eti-Osa": ["Eti-Osa East", "Ikoyi-Obalende", "Iru-Victoria Island"],
  "Ibeju-Lekki": ["Lekki"],
  "Ifako-Ijaiye": ["Ojokoro"],
  "Ikeja": ["Ojodu", "Onigbongbo"],
  "Ikorodu": ["Igbogbo-Baiyeku", "Ijede", "Ikorodu North", "Ikorodu West", "Imota"],
  "Kosofe": ["Agboyi-Ketu", "Ikosi-Isheri"],
  "Lagos Island": ["Lagos Island East"],
  "Lagos Mainland": ["Yaba"],
  "Mushin": ["Odi-Olowo/Ojuwoye"],
  "Ojo": ["Iba", "Oto-Awori"],
  "Oshodi-Isolo": ["Ejigbo", "Isolo"],
  "Shomolu": ["Bariga"],
  "Surulere": ["Coker-Aguda", "Itire-Ikate"],
};

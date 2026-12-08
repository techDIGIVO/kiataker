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

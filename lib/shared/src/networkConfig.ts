export const NETWORK_CONFIG = {
  parentPma: {
    name: "Forgotten Formula PMA",
    ein: "93-4726660",
    trusteeName: "Michael Blake",
    trusteeTitle: "Trustee",
  },
  contact: {
    phone: "940.597.0117",
    email: "blake@forgottenformula.com",
    infoEmail: "info@forgottenformula.com",
    address: {
      poBox: "P.O. Box 147",
      city: "Justin",
      state: "TX",
      zip: "76247",
      full: "P.O. Box 147, Justin TX 76247",
    },
  },
  accounting: {
    contactName: "Susan Carlton",
    contactEmail: "susan@carltontax.com",
    contactPhone: "+1 (585) 402-3651",
    contactWhatsApp: "https://wa.me/15854023651",
  },
  membership: {
    fee: 10,
    currency: "USD",
  },
  branding: {
    appName: "Allio",
    moduleName: "PMA Filing Manager",
    fullTitle: "Allio — PMA Filing Manager",
  },
} as const;

export type NetworkConfig = typeof NETWORK_CONFIG;

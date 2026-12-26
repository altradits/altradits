// Manual mobile-money rails: exact instructions for paying by hand when no
// automated rail can settle (no data, no partner, outage). The app shows these
// on its Help card, cached for offline use. No money moves through Roam here.
// Information only.
//
// Number shapes and payer steps follow Minmo's open payment-channels registry
// (https://github.com/minmoto/payment-channels), MIT licensed,
// Copyright (c) 2026 minmo.to, with gratitude. Patterns below are quoted from
// the registry schemas (et/telebirr_phone, tz/mpesa_phone, tz/airtel_money_phone,
// tz/mixx_phone); words are shortened for a phone screen.
//
// USSD codes are Machankura's published Lightning codes (https://8333.mobi/):
// Kenya *483*8333#, Malawi *384*8333#, Ghana *920*8333#, Namibia *142*8333#,
// Nigeria *347*8333#. Machankura is custodial and needs an account; it is the
// last resort, not the default. Tanzania's code is unconfirmed and stays out
// until verified: a wrong code strands the traveler it claims to save.
export const MANUAL_RAILS = [
  {
    id: "telebirr-manual", country: "Ethiopia", network: "Telebirr", currency: "ETB",
    dial: "251", digits: 9, starts: ["9", "7"], pattern: "^\\+251[79][0-9]{8}$",
    example: "+251912345678", ussd: null,
    payer: ["Send the exact amount to the shown Telebirr number.", "Use the Telebirr app or dial *127#."],
    payee: ["Keep the Telebirr message. It is the receipt if the payment is disputed."],
  },
  {
    id: "tz-mpesa-manual", country: "Tanzania", network: "M-Pesa", currency: "TZS",
    dial: "255", digits: 9, starts: ["6", "7"], pattern: "^\\+255[67][0-9]{8}$",
    example: "+255755123456", ussd: null,
    payer: ["Send the exact amount to the shown M-Pesa number."],
    payee: ["Keep the M-Pesa message with its code."],
  },
  {
    id: "tz-airtel-manual", country: "Tanzania", network: "Airtel Money", currency: "TZS",
    dial: "255", digits: 9, starts: ["6", "7"], pattern: "^\\+255[67][0-9]{8}$",
    example: "+255786123456", ussd: null,
    payer: ["Send the exact amount to the shown Airtel Money number."],
    payee: ["Keep the Airtel Money message with its code."],
  },
  {
    id: "tz-mixx-manual", country: "Tanzania", network: "Mixx by Yas", currency: "TZS",
    dial: "255", digits: 9, starts: ["6", "7"], pattern: "^\\+255[67][0-9]{8}$",
    example: "+255717123456", ussd: null,
    payer: ["Send the exact amount to the shown Mixx number. Mixx was Tigo Pesa."],
    payee: ["Keep the Mixx message with its code."],
  },
  {
    id: "machankura-ke", country: "Kenya", network: "Machankura", currency: "BTC",
    dial: "254", digits: 0, starts: [], pattern: "", example: "*483*8333#", ussd: "*483*8333#",
    payer: ["Dial *483*8333# on any phone, with or without data.", "Needs a Machankura account. Small amounts only."],
    payee: ["Confirm the sats arrived before handing over goods."],
  },
  {
    id: "machankura-mw", country: "Malawi", network: "Machankura", currency: "BTC",
    dial: "265", digits: 0, starts: [], pattern: "", example: "*384*8333#", ussd: "*384*8333#",
    payer: ["Dial *384*8333# on any phone, with or without data.", "Needs a Machankura account. Small amounts only."],
    payee: ["Confirm the sats arrived before handing over goods."],
  },
  {
    id: "machankura-gh", country: "Ghana", network: "Machankura", currency: "BTC",
    dial: "233", digits: 0, starts: [], pattern: "", example: "*920*8333#", ussd: "*920*8333#",
    payer: ["Dial *920*8333# on any phone, with or without data.", "Needs a Machankura account. Small amounts only."],
    payee: ["Confirm the sats arrived before handing over goods."],
  },
  {
    id: "machankura-ng", country: "Nigeria", network: "Machankura", currency: "BTC",
    dial: "234", digits: 0, starts: [], pattern: "", example: "*347*8333#", ussd: "*347*8333#",
    payer: ["Dial *347*8333# on any phone, with or without data.", "Needs a Machankura account. Small amounts only."],
    payee: ["Confirm the sats arrived before handing over goods."],
  },
  {
    id: "machankura-na", country: "Namibia", network: "Machankura", currency: "BTC",
    dial: "264", digits: 0, starts: [], pattern: "", example: "*142*8333#", ussd: "*142*8333#",
    payer: ["Dial *142*8333# on any phone, with or without data.", "Needs a Machankura account. Small amounts only."],
    payee: ["Confirm the sats arrived before handing over goods."],
  },
];

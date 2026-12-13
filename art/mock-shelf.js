/* SAMPLE DATA for the Mchoro shelf design (?mock=1 only). Nine products,
one per category, across five sample creatives. Labeled sample everywhere
it renders. Baraza studios replace it: delete this file then. Pure data,
no DOM: the test suite reads this exact file. */
(function () {
  "use strict";
  var MOCK = [
    { id: "mock-ayo", shop: "Ayo", bio: "Painter in Kisumu.", settle: "mpesa", verified: true,
      works: [
        { id: "m-art", title: "Lake Dawn", kes: 5000, kind: "art", fulfil: "Pickup Saturday.", img: false,
          cover: "#7a2e2e", blurb: "Acrylic on canvas. Fishing boats at first light." },
        { id: "m-music", title: "Mvua Single", kes: 200, kind: "music", fulfil: "MP3 by WhatsApp after payment.", img: false,
          cover: "#1f4d3a", blurb: "Three minutes of rain-season benga." },
      ] },
    { id: "mock-nia", shop: "Nia", bio: "Fashion in Nairobi.", settle: "mpesa", verified: true,
      works: [
        { id: "m-fashion", title: "Kitenge Wrap", kes: 3500, kind: "fashion", fulfil: "Courier in 3 days.", img: false,
          cover: "#8a5a17", blurb: "One wrap skirt, cut to your size." },
        { id: "m-craft", title: "Sisal Basket", kes: 1500, kind: "craft", fulfil: "Pickup Saturday.", img: false,
          cover: "#5d4a1f", blurb: "Hand-woven market basket." },
      ] },
    { id: "mock-otis", shop: "Otis", bio: "Film in Kampala.", settle: "sats", verified: false,
      works: [
        { id: "m-film", title: "Market Day", kes: 800, kind: "film", fulfil: "Private link after payment.", img: false,
          cover: "#1e3a5f", blurb: "A twelve minute market portrait." },
        { id: "m-photo", title: "Fishermen Print", kes: 2500, kind: "photo", fulfil: "A4 print by courier.", img: false,
          cover: "#37474f", blurb: "Silver print, signed edition of 20." },
      ] },
    { id: "mock-zara", shop: "Zara", bio: "Words in Dar es Salaam.", settle: "mpesa", verified: true,
      works: [
        { id: "m-words", title: "Poems Chapbook", kes: 600, kind: "words", fulfil: "PDF after payment.", img: false,
          cover: "#4a235a", blurb: "Fourteen poems about the coast." },
        { id: "m-stage", title: "Rooftop Show", kes: 1000, kind: "stage", fulfil: "Ticket code by SMS.", img: false,
          cover: "#641e16", blurb: "One night, one rooftop, ten songs." },
      ] },
    { id: "mock-kito", shop: "Kito", bio: "Beats in Kigali.", settle: "sats", verified: false,
      works: [
        { id: "m-other", title: "Beat Pack", kes: 3000, kind: "other", fulfil: "ZIP by email after payment.", img: false,
          cover: "#0e6251", blurb: "Five beats, full license." },
      ] },
  ];
  window.MockShelf = MOCK;
})();

// Via Alpina Lodge Makuti (Mamboleo, Kisumu): the room catalog and stay
// pricing behind /via-alpina. Pure validation and maths only; money moves
// in api/via-alpina.js through lib/lightning.js, exactly as tips do.
//
// Nightly rates are direct online booking rates in KES, set from competitor
// anchors (docs/via-alpina/research.md) because the lodge publishes no
// tariff. The lodge can change them without a code change:
// VIA_ALPINA_DOUBLE_KES / VIA_ALPINA_TWIN_KES.
export const CURRENCY = "KES";
export const MAX_NIGHTS = 30;

const envRate = (key, fallback) => {
  const n = Number(process.env[key]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

export const ROOMS = [
  {
    id: "double",
    name: "Double Room",
    beds: "1 double bed with a canopy net",
    maxGuests: 2,
    envRate: "VIA_ALPINA_DOUBLE_KES",
    defaultKes: 6500,
    img: "/via-alpina/img/room-double-canopy.jpg",
    features: ["Private bathroom with shower", "Bathrobes and slippers", "Flat-screen TV", "Wardrobe", "Free WiFi"],
  },
  {
    id: "twin",
    name: "Twin Room",
    beds: "2 single beds with canopy nets",
    maxGuests: 2,
    envRate: "VIA_ALPINA_TWIN_KES",
    defaultKes: 6000,
    img: "/via-alpina/img/supplement-twin.jpg",
    imgNote: "Illustrative photo",
    features: ["Private bathroom with shower", "Bathrobes and slippers", "Flat-screen TV", "Wardrobe", "Free WiFi"],
  },
];

export const kesPerNight = (room) => envRate(room.envRate, room.defaultKes);
export const roomById = (id) => ROOMS.find((r) => r.id === id) || null;

export function publicRooms() {
  return ROOMS.map((r) => ({
    id: r.id, name: r.name, beds: r.beds, maxGuests: r.maxGuests,
    kesPerNight: kesPerNight(r), img: r.img, ...(r.imgNote ? { imgNote: r.imgNote } : {}),
    features: r.features,
  }));
}

const bad = (message) => Object.assign(new Error(message), { status: 400 });

// A YYYY-MM-DD day that exists on the calendar, or null.
export function parseDay(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(y, mo - 1, d);
  const dt = new Date(t);
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? t : null;
}

// Validate a stay and price it in KES. `today` is a YYYY-MM-DD string so
// tests (and the API) control the clock. Throws with status 400.
export function quote({ room, checkin, checkout, guests } = {}, today = new Date().toISOString().slice(0, 10)) {
  const r = roomById(room);
  if (!r) throw bad("Choose a room.");
  const inT = parseDay(checkin), outT = parseDay(checkout), todayT = parseDay(today);
  if (inT === null || outT === null) throw bad("Pick a check-in and a check-out date.");
  if (todayT !== null && inT < todayT) throw bad("Check-in cannot be in the past.");
  if (outT <= inT) throw bad("Check-out must be after check-in.");
  const nights = (outT - inT) / 86400000;
  if (nights > MAX_NIGHTS) throw bad(`Stays are up to ${MAX_NIGHTS} nights online. For a longer stay, contact the lodge.`);
  const g = Number(guests);
  if (!Number.isInteger(g) || g < 1 || g > r.maxGuests) throw bad(`This room sleeps ${r.maxGuests}. Choose another room or fewer guests.`);
  const rate = kesPerNight(r);
  return {
    room: r, roomId: r.id, roomName: r.name,
    checkin: String(checkin), checkout: String(checkout),
    nights, guests: g, kesPerNight: rate, kesTotal: rate * nights,
  };
}

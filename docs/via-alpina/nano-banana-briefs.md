# Via Alpina: Nano Banana briefs

For Stanley to paste into Nano Banana. No Nano Banana plugin is connected in
either coding CLI session that built this (checked 2026-12-26: no such tool
or skill is available), so this file is the handoff. Four generated
supplements sit in the gaps today and are labelled illustrative on the site.
When Nano Banana returns better images, save each over the target filename in
`via-alpina/img/` and the site picks them up with no code change. Prefer real
lodge photographs over any generated image when the lodge can shoot them:
shot list at the end.

## Style lock for every image

Match the five real listing photos, not a luxury resort look:

- White walls, marble-effect tile floors, dark wood doors and bed frames.
- White canopy mosquito nets over beds, grey bed runners, white linen.
- Black rattan restaurant chairs and tables, blue curtains, warm wood bar.
- Warm natural light. Ordinary, clean, friendly East African lodge.
- No text, no readable signage, no brand logos, no watermarks.
- Negative prompt for all: luxury resort, mansion, infinity pool, spa,
  marble palace, people staring at camera, text, logo, watermark.

Palette for frontend work: cream background #FAF6EF, deep green #1D4A34 for
headings and buttons, terracotta #B85C33 for prices and small accents,
bitcoin orange #F7931A only inside the payment panel. Headings in a serif
(Georgia), body in system sans. No external fonts, no external images.

## Images to generate

### I1. Exterior hero (replaces supplement-exterior.jpg)

Prompt: Photorealistic wide daylight photograph of a modest small lodge in
Kisumu, Kenya: two-storey cream painted building, brown wooden doors and
window frames, tiled entrance veranda with chairs, neat gravel parking with
two ordinary cars, trimmed hedges, small lawn with flowering bushes, one palm
tree, blue sky with light cloud. Soft afternoon light. Landscape 16:9,
minimum 1600 px wide. Target: via-alpina/img/supplement-exterior.jpg

### I2. Garden terrace evening (replaces supplement-garden.jpg)

Prompt: Photorealistic photograph of a lodge garden in Kisumu at dusk:
green lawn, rattan chairs and small tables under trees, warm garden lamps,
flowering hedges, a stone path to the lodge building softly out of focus,
quiet and peaceful. Landscape 16:9, minimum 1600 px wide.
Target: via-alpina/img/supplement-garden.jpg

### I3. Twin room (replaces supplement-twin.jpg)

Prompt: Photorealistic photograph of a modest twin hotel room in a Kenyan
lodge: two single beds with white linen, grey runners and white canopy
mosquito nets, dark wood headboards, marble-effect tiled floor, one small
wooden chair, plain light walls, soft daylight. Simple and clean, matching a
canopy double room. Landscape 4:3, minimum 1200 px wide.
Target: via-alpina/img/supplement-twin.jpg

### I4. Bathroom (new: via-alpina/img/bathroom.jpg)

Prompt: Photorealistic photograph of a clean modest en-suite lodge bathroom:
white tiles, walk-in shower with glass screen, simple sink and mirror,
folded white towels, small toiletries, bright daylight from a frosted
window. Ordinary four-star town lodge standard, not a luxury spa.
Portrait 3:4, minimum 1000 px tall. Target: via-alpina/img/bathroom.jpg
(also add an img tag in the rooms section when it lands.)

### I5. Breakfast (replaces supplement-breakfast.jpg)

Prompt: Photorealistic close photograph of a lodge breakfast on a rattan
table: eggs, toast, avocado, tea, fresh tropical fruit plate with mango and
pineapple, glass of juice. Black rattan chairs softly blurred behind.
Morning light. No people. Landscape 4:3, minimum 1200 px wide.
Target: via-alpina/img/supplement-breakfast.jpg

### I6. Dinner plate (new: via-alpina/img/dinner.jpg)

Prompt: Photorealistic photograph of a served lodge dinner plate: grilled
tilapia fish with ugali and sukuma wiki greens, lemon wedge, on a dark
wooden table in a warm restaurant, soft evening light, black rattan chairs
blurred behind. Appetising close-up. Landscape 4:3, minimum 1200 px wide.
Target: via-alpina/img/dinner.jpg

### I7. Lake Victoria sunset (new: via-alpina/img/lake.jpg)

Prompt: Photorealistic photograph of sunset over Lake Victoria near Kisumu:
calm water, a wooden fishing boat silhouette, orange and pink sky, distant
green shoreline. Landscape 16:9, minimum 1600 px wide, used small in the
Getting here section. Target: via-alpina/img/lake.jpg

## Frontend design brief

Build order on the page, borrowing Ciala Resort's structure:

1. Sticky header: lodge name left, links (Rooms, Dining, Garden, Getting
   here, FAQ) and a green Book Now button right. On phones the Book Now
   becomes a full-width bar pinned to the bottom.
2. Hero: I1 full width, one promise line "A quiet garden lodge at Mamboleo,
   Kisumu", sub-line with airport distance, Book now button scrolling to
   booking. Small "Illustrative exterior" chip on the photo.
3. Rooms: two cards (Double with real canopy photo, Twin with I3). Each:
   beds, guests, private shower, bathrobes and slippers, TV, wardrobe, WiFi,
   price per night in KSh, Book this room button that preselects the room in
   the booking form.
4. Dining and bar: real restaurant and bar photos side by side, short copy,
   I5 breakfast and I6 dinner as smaller tiles.
5. Garden and work: I2 plus the real laptop guest photo. Copy: garden sits,
   WiFi at the tables, airport 6 km.
6. Booking: room select, check-in and check-out dates, guests, name, phone or
   email. Live total in KSh as dates change (display only; the server
   recomputes). Submit shows the payment panel.
7. Payment panel (bitcoin orange accents only here): QR code, amount in KSh
   and sats, Copy invoice button, Open in wallet button, clear waiting
   state, invoice expiry countdown in words, and a confirmed state showing
   the VA receipt code. No card option is shown anywhere.
8. Getting here: address, distance list, I7 lake photo, directions link.
9. FAQ: check-in from 12:00, pets welcome, free parking, non-smoking, how
   bitcoin payment works in four short steps, refunds by arrangement with
   the lodge.
10. Footer: address line, "Payments run on bitcoin over Lightning through
    Altradits infrastructure", photo credit line (lodge listing photos plus
    illustrative marked images).

Accessibility: real form labels, focus visible, buttons at least 44 px,
alt text on every photo, status messages announced politely.

## Real photo shot list for the lodge (beats generation)

If the lodge can shoot a phone photo set, these replace every supplement:

1. Front of the building from the road, daylight, cars parked tidy.
2. Entrance sign close enough to read (real sign, one photo only).
3. Garden wide shot with entrance in frame.
4. Twin room made up with nets tied back.
5. Bathroom shower and sink.
6. Breakfast tray as served. 7. Dinner plate as served.
8. Bar wide shot without bottles held up. 9. Parking area.
Send originals, not screenshots, for the best quality.

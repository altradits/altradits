# Take Bitcoin. Get M-Pesa.

## Inside the Altradits homepage, feature by feature

This article explains one page only: the Altradits homepage at
altradits.com. It walks through every section a visitor meets, the
technology that serves the page, and the problem each choice answers for
the people the page is built for. Those people are shop owners and their
customers in Kisumu, Kenya. The page tells their story, not the maker's.

The short version first. A shop owner who lands on this page can, within
one screen of reading, understand a free way to accept Bitcoin at the
till and watch the money arrive as shillings in M-Pesa. No card machine.
Nothing to install. No new device for the staff to learn. One printed QR
code does the whole job.

### The sticky top bar: four plain words

At the very top, under the Altradits logo, sit four links: Shop, Wallet,
Till, and Donate. The Donate link is a filled orange pill. The other three
are quiet text.

**Pain it solves.** A visitor who has never heard of Bitcoin tools should
never have to decode names like kTown, Ye₿ente or Ndalashi before she
knows which door is hers. "Shop" is for the person who sells. "Wallet" is
for the person who carries money. "Till" is for sending to a phone
number. Each word is a job, not a brand.

**Gain for the user.** She clicks the word that matches her errand and
lands on the right tool. The orange Donate pill stays visible while
scrolling, because support for the work should always be one tap away.
The bar sticks to the top as she reads, so help is never lost.

**Technology.** Plain HTML links styled with CSS. The bar uses a light
blur backdrop so text stays readable over scrolling content. Links are at
least 44 pixels tall, the minimum comfortable touch target on a phone.
On narrow phones the words shrink slightly rather than wrapping into a
menu nobody asked for.

### The hero: one promise, one button, one photograph

The first screen carries the whole pitch in five words: "Take bitcoin.
Get M-Pesa." Below it sits a single orange button, "Get kTown". Beside
the words stands a photograph of the product: a printed QR stand, the
kind that sits on a counter next to the till roll and the card reader
that no longer needs to be there.

**Pain it solves.** Most payment pitches ask small shops to buy hardware,
sign contracts, or learn a new system before the first sale. This page
refuses that bargain. It shows the entire product in one image. If
someone can print a QR code, they already own the hardware.

**Gain for the user.** The shop owner sees, in seconds, that accepting
Bitcoin costs her nothing to buy and nothing to install. The customer
sees that paying her takes the wallet already on his phone. The headline
pairs the two currencies honestly: bitcoin comes in, shillings land.
Neither side is asked to change how it keeps its money.

**Technology.** The headline uses a fluid type size that grows and
shrinks with the screen, so it fills a phone and a desktop without ever
wrapping awkwardly. The photograph loads first on purpose
(`fetchpriority="high"`), so the product appears before any decoration.
Its exact dimensions are declared in the markup, which means the page
never jumps around while the image loads. The whole photograph is also
the link to the shop page, and the keyboard focus ring wraps the whole
card, so the picture behaves like the button it is.

### Free for Kisumu shops: the pilot strip

Directly under the hero, three numbered rows make the offer concrete:

1. **Open now in Kisumu.** Limited places. Nothing to buy or install.
2. **Keep your full price.** The customer covers the 1% fee.
3. **Straight to M-Pesa.** kTown never holds money. No price-swing risk.

**Pain it solves.** Small retailers live on thin margins and are rightly
suspicious of "free" offers that hide charges later. They also fear
holding a volatile asset between sale and spending. Rows two and three
answer both fears before they are even raised. The fee exists, it is 1%,
and the customer side carries it. The shop's price is the shop's price.

**Gain for the user.** The owner keeps every shilling she charged. The
money she receives is shillings in the M-Pesa account she already trusts,
so there is no price-swing risk between the sale and the money arriving.
And because kTown never holds the money, her till keeps working even if
the free pilot one day stops.

**Technology.** Nothing on this strip needs JavaScript. The rows are a
plain ordered list with large numerals. On wide screens the heading
sticks in place while the rows scroll beside it, which keeps the offer
visible without repeating it. On phones the strip simply stacks.

### Three steps: register, print, get paid

The next section is written for the shop owner and her staff:

1. **Register your M-Pesa number.** Add your shop name and a 6-digit PIN.
   It takes a few minutes.
2. **Print your QR.** Only one on display. Put out a copy, or save the
   picture to your phone.
3. **Get paid in shillings.** Money reaches M-Pesa with its code. Your
   history shows them all.

**Pain it solves.** Every new payment tool usually arrives with training
days, a salesperson, and a manual. This section promises the opposite in
one line: "No app store, no special device, no crypto training for your
staff." The only new habit is printing a page.

**Gain for the user.** Registration needs what the owner already has: an
M-Pesa number, a shop name, and a phone. Each payment lands with its
M-Pesa code, which is the record Kenyan traders already use to prove a
sale happened. The history view means the day's takings can be checked
without a notebook.

**Technology.** The steps are semantic HTML, a real ordered list, so
screen readers announce them as steps one, two, three. The layout is a
fluid grid: a narrow heading rail on the left and the steps on the right
at desktop width, one column on a phone. Spacing and type sizes scale
with the screen through CSS `clamp()`, so nothing jumps between device
sizes and nothing is sized in rigid pixels.

### Clear for everyone at the till

Three short rows cover the three people at a real counter:

- **Any wallet pays.** Whatever Lightning wallet the customer carries
  works here.
- **Free for the shop.** The 1% conversion fee sits on the customer. The
  shop owes nothing.
- **Nobody in the middle.** kTown never holds money. Payouts go straight
  to the shop's M-Pesa.

**Pain it solves.** At a busy till, every extra question costs money.
Which wallet? Whose fee? Where is the money resting? Each row removes
one question permanently. The customer does not download anything new.
The shop does not open a second account. No third party holds the funds
overnight.

**Gain for the user.** The customer keeps the wallet he trusts. The shop
owes nothing for the service. And both sides can verify the path of the
money: from the customer's wallet, through the payout conversion, into
the shop's M-Pesa. Nothing pools anywhere it should not.

**Technology.** These rows are static text in a two-column fluid grid.
There is no carousel, no autoplaying anything, and no script required to
read the page. That matters on the connections and phones this page is
built for.

### Four names, one project

Further down, a section called "Four names, one project" maps the whole
family in four rows. Each row gives a name, one plain sentence about its
job, and one link:

- **Altradits.** The project. Free Bitcoin tools and learning. → See all
  apps.
- **Ye₿ente.** The starter wallet. Open in a minute. Cash out to M-Pesa.
  → Ye₿ente guide.
- **kTown.** The shop till. Print one QR. Sales land in M-Pesa. → Get
  kTown.
- **Ndalashi.** The phone-number till. Enter a number. M-Pesa lands
  there. → Get Ndalashi.

**Pain it solves.** Four products usually mean four websites, four
accounts and four learning curves. A first-time visitor needs a map, not
a maze. This section is that map, and the top bar's Shop, Wallet and
Till words are the shortcuts into it.

**Gain for the user.** Each tool has one job, so nothing asks to be two
things at once. The wallet is for carrying and cashing out. kTown is for
selling. Ndalashi is for sending to a phone number. Altradits is the
project that holds them together and publishes the learning. A user
picks the single door that matches today's task.

**Technology.** The rows are a definition list, the HTML element built
for name-and-description pairs. Search engines and assistive readers get
the structure for free. On wider screens each row places its link at the
far right, so the eye scans names first and actions second.

### Questions: ten honest answers

The FAQ section answers, in order: what kTown is, what the shop needs,
what the customer needs, whether it is free, who holds the money, how
the shop gets paid, what happens when a payment fails, who can join the
pilot, what kTown knows about the shop, and what happens if kTown stops.

Two answers deserve quoting, because most payment pages avoid them. On
failure: "Payments, refunds and failed payments are between the payer,
the payout partner and M-Pesa. kTown cannot refund or reverse a payment."
On privacy: the shop's M-Pesa number, its shop and M-Pesa names, and its
payment records are kept, and "Nothing about who pays is asked for or
stored."

**Pain it solves.** Trust. A shop owner handing her payment flow to a
new tool needs to know the worst case before the best case. Limits
stated plainly, in advance, are worth more than promises.

**Gain for the user.** She learns the joining limits too: shops in
Kisumu, limited places, registration in a few minutes. And she learns
the exit guarantee: if the pilot stops, her address with the payout
partner keeps working, because the money never passed through kTown.

**Technology.** Each answer folds open with the browser's native
`<details>` element. No JavaScript is needed to read them, they work
with the keyboard, and the same ten answers are published in structured
data (JSON-LD FAQPage) so search engines and AI assistants can quote
them accurately instead of guessing.

### Join the Kisumu pilot, and the footer

The page closes with one repeated invitation, "Join the Kisumu pilot",
and the same orange button. Repetition here is deliberate: the hero
promise at the top and the invitation at the bottom bookend the reading,
so a visitor who scrolled for proof meets the action again at the moment
she is convinced.

The footer then does quiet, important work. It anchors the project to
its source, the Bitcoin whitepaper, with Satoshi Nakamoto's own words:
"A purely peer-to-peer version of electronic cash." (Satoshi Nakamoto,
2008, linked to bitcoin.org.) Under it sit the practical links: the
tools, the kTown terms, the Ye₿ente wallet and guide, the Library,
Contact, and the project's GitHub, LinkedIn, X and TikTok profiles.

**Pain it solves.** A free money tool asks for a large amount of trust
up front. The footer answers "who is behind this, on what principles,
and where do I find the terms" in one glance.

**Gain for the user.** Every fact on the page is checkable: the terms
are one click away, the code is public on GitHub, and the founding
document is linked rather than paraphrased.

## The technology under the page

A homepage about money should itself behave like money infrastructure:
fast, locked down, and boring in the best sense. Here is how this one
is built, checking against the live code.

**One static page, served by a small Node server.** The homepage is a
single HTML file. There is no framework, no database lookup and no
client-side rendering for the reading content: every word on the page is
in the file itself. The server is Node's built-in HTTP server
(`http.createServer` in `server.mjs`) with no web framework in front of
it. Fewer moving parts means fewer ways for the page to break, be slow,
or be quietly altered.

**Speed is a feature, not a polish step.** Responses are compressed
once per version with Brotli (falling back to gzip) and cached in
memory. Font files are served with a one-year immutable cache. The two
brand fonts are self-hosted in the smallest practical format (WOFF2):
the display face is about 41 KB and the text face about 20 KB for the
Latin set, both preloaded, both `font-display: swap` so text appears
immediately even before a font arrives. The hero photograph is about
91 KB. The page's only script is a few hundred bytes. On a modest phone
and a modest connection, the page is readable almost as soon as it is
requested, with no layout jumping while assets settle.

**Self-hosted open fonts.** The typefaces are Bricolage Grotesque and
Figtree, both under the SIL Open Font License 1.1, served from this
site's own origin. That choice removes a third-party request from every
visit. It also removes a third party who could observe visitors. Latin
Extended subsets carry the ₿ glyph, so the bitcoin symbol renders in
the brand faces instead of falling back to a mismatched system glyph.

**A script policy with one allowed fingerprint.** The page carries a
Content Security Policy. Scripts may load only from this site, and the
single inline script is pinned by its SHA-256 hash: change one character
and the browser refuses to run it. Connections (`connect-src`) are
restricted to this site itself. Objects are denied, the base URI is
locked, and forms may only submit here. A small reporter script
(`assets/report.js`, 840 bytes) tells the project's security watch when
the policy blocks something that is not ours, such as an injected
script. Skipped reports from browser extensions are filtered out rather
than treated as attacks.

**Server-side security headers on every response.** The Node server
adds: `Strict-Transport-Security` (one year, HTTPS always),
`X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`,
`Cross-Origin-Opener-Policy: same-origin`, a strict referrer policy,
and a permissions policy that switches camera, microphone and geolocation
off for this page. The page's own script also refuses to render inside
a frame, which stops clickjacking from a lookalike site.

**Almost no JavaScript.** The page ships one small inline script doing
two jobs: the frame guard above, and a passive scroll listener that
adds a shadow under the sticky bar once the visitor scrolls. The FAQ
folds, the layout, the links and the reading experience all work with
JavaScript disabled entirely. Preferences are respected too: smooth
scrolling and transitions only apply when the visitor has not asked the
browser to reduce motion.

**A fluid responsive system, not fixed pixels.** Content sits in a
container capped at 1200px with 1rem gutters: `min(100% - 2rem, 1200px)`.
Headings, body text, buttons and section padding all scale with the
viewport through `clamp()`. Sections use a 32/68 grid on wide screens
(heading rail left, content right) and stack in reading order on
phones. Paragraphs are capped at 56 characters of measure, so lines stay
easy to scan. Touch targets are at least 44px. The result is one page
that is comfortable at phone width, tablet width and desktop width,
without a separate mobile site to maintain or drift out of sync.

**Built to be found, and quoted accurately.** The page declares a
canonical URL, descriptive title and meta description, and Open Graph
and Twitter cards with a 1200×630 social image, so a shared link shows
the promise and the till photograph. Five JSON-LD blocks describe the
two applications with their free price, the organization and its
founder, the website, and the ten FAQ answers. A `sitemap.xml`,
`robots.txt` and an `llms.txt` file are published alongside, so search
engines and AI assistants can crawl the site and reference its answers
instead of inventing them.

**The money path, as the page states it.** Customers pay in sats over
the Lightning Network from any wallet. A payout partner converts to
shillings for a 1% fee, which the customer covers on the pay page, and
pays the shop's M-Pesa number, with the M-Pesa code recorded in the
shop's history. kTown is not a wallet and never holds the money. That
single architectural choice is why the exit guarantee above can be made
at all.

## How I can help anyone building the same

I build these tools in the open, and I teach while I build. If you are
putting together a Bitcoin till, a wallet for first-time users, or a
phone-number payment flow anywhere in Africa, the homepage you just read
is the public face of lessons I am willing to share:

- **The code.** The projects are on GitHub under the Altradits
  organization, including this site and the Ye₿ente wallet. Read it,
  fork it, open issues. The till flow, the QR registration and the
  payout shape are all inspectable rather than hidden behind a sales
  call.
- **The order of operations.** Start from the user's pain, not the
  technology. One QR before a dashboard. Shillings in M-Pesa before a
  lecture on volatility. A wallet that opens in a minute before a
  spelling lesson on addresses. Every section of the homepage exists
  because a real counter conversation demanded it.
- **Honest limits, published early.** The FAQ prints what the tool
  cannot do (refund, reverse, survive its own shutdown) on the same
  page that asks for trust. Builders copying this model will find the
  questions arrive anyway; answering them in public, first, is cheaper.
- **Teaching alongside.** The Library and the Ye₿ente guide exist
  because a till alone does not create adoption. People need a place to
  learn at their own pace, in plain words, before money moves.

If any of that is useful to your build, write through the Contact page.
I would rather answer one builder well than pitch ten.

## Dunga Beach, 24 January 2027

This work has a physical home and a date. On 24 January 2027, the plan
is to launch publicly at Dunga Beach in Kisumu, with the shops and builders who have been part of the pilot. Dunga is where the tools stop
being a website and become a neighbourhood habit: a customer scanning
one printed QR at the counter she already uses, watched by the owner who
registered her number in minutes.

The launch is the point of everything above. A homepage can explain a
till. Only a living circular economy, where bitcoin earned at one stall
is spent at the next, proves it. That is what we are setting out to
show, in public, on that date.

## Donations: fuel for building and teaching at once

Everything on the homepage is free to use. Free is a deliberate price,
not an accident, and it has to be paid for somehow. The orange Donate
button in the top bar is the honest answer to "how".

Donations toward Bitcoin adoption go directly into the work this page
describes: keeping the tools free for the next shop, onboarding pilot
businesses in person, printing and replacing till materials, and
teaching new users in plain language while the tools are being built.
Building and teaching at the same time costs more than either alone.
Every class held at a shop counter is also a product test. Every pilot
onboarding is also a lesson learned. A donation therefore does double
work: it funds the next feature and the next person who needs it
explained.

The Donate page gives one Bitcoin address, `bc1qqlhxnwea0p4uvja4kqup8xtn87th5cemrk6496`,
with a Copy button and an "Open in wallet" link, so a supporter can give from whatever wallet she
already trusts, in any amount she chooses. No account, no form about
the donor, no fee taken by this site: the gift moves wallet to wallet,
the same peer-to-peer way the whitepaper describes.

If you cannot give, there are two free ways to help that matter just as
much. Share the page with a shop owner who hates card-machine fees. And
if you build, take the lessons above and adapt them. Copying a useful
pattern is adoption too.

## Sources

- The homepage itself: altradits.com (sections, prices, help text and
  the 1% conversion fee quoted throughout are from the page).
- “A purely peer-to-peer version of electronic cash,” Satoshi Nakamoto,
  2008: https://bitcoin.org/bitcoin.pdf (quoted in the footer).
- Server and asset facts (compression, cache policy, security headers,
  font sizes, script policy) are from `server.mjs`, `index.html` and
  `/assets/` in the public repository,
  https://github.com/altradits/altradits.
- The planned launch date and place, 24 January 2027 at Dunga Beach,
  Kisumu, is the author's plan as stated for this article.

# Art face: Baraza language review sheet

Issue: #748. Scope: every user-facing English and Kiswahili string in the
art pages (`art/index.html`, `art/pay.html`, `art/terms.html`, `art/app.js`,
`art/pay.js`, `art/dm.js`, plus the shared words in `assets/till-core.js`).
`art/dm-vault.js`, `art/vendor/` and `art/style.css` carry no user words.
Test: `test/art-sw-review.test.mjs` proves each row below renders and
flags drift.

How to review: read each row, fix the SW column where the wording is off,
and land the fixes in one PR. Reviewers own the words; this sheet only
lists what ships today. `(missing)` means no Kiswahili exists yet. `{N}`
and `{shop}` are filled in at render time. The Shows column says how the
row reaches the screen: `html` (a `data-i18n` element), `js` (a `t()`
call), `both`, `dead` (in both language tables but never rendered),
`static` (a literal in the file), `template` (a literal with a filled
value). Flags F1 to F12 sit below the tables.

## 1. Studio app keys (`art/index.html`, `art/app.js`, shared core)

| Key | EN | SW | Page | Shows |
| qr | QR | QR | studio | html |
| settings | Settings | Mipangilio | studio | html |
| printCard | Print card | Chapisha kadi | studio | html |
| printSheet | Print sheet | Chapisha karatasi | studio | html |
| savePng | Save PNG | Hifadhi PNG | studio | html |
| honest | Mchoro holds no money. M-Pesa sales convert sats for a 1% rail fee. Sats sales go straight to you. | Mchoro haishiki pesa. Mauzo ya M-Pesa hubadilisha sats kwa ada ya asilimia 1. Mauzo ya sats huenda moja kwa moja kwako. | studio | html |
| register | Register | Jisajili | studio | html |
| phone | M-Pesa number | Nambari ya M-Pesa | studio | html |
| shop | Artist name | Jina la msanii | studio | html |
| mpesaName | M-Pesa name (as M-Pesa shows it) | Jina la M-Pesa (kama M-Pesa) | studio | html |
| pin | 6-digit PIN | PIN ya tarakimu 6 | studio | html |
| bio | Bio line | Sentensi ya wasifu | studio | html |
| works | Works | Kazi | studio | html |
| worksHint | Up to 5 priced works. Each needs a title, a KES price, and one line saying how the buyer gets it. | Hadi kazi 5 zenye bei. Kila moja inahitaji kichwa, bei ya KES, na mstari mmoja wa jinsi mnunuzi ataipata. | studio | html |
| workTitle | Title | Kichwa | studio | js |
| workPrice | Price (KES) | Bei (KES) | studio | js |
| workKind | Kind | Aina | studio | js |
| workFulfil | Buyer gets it by | Mnunuzi ataipata kwa | studio | js |
| addWork | Add work | Ongeza kazi | studio | html |
| removeWork | Remove | Ondoa | studio | js |
| photo | Photo | Picha | studio | js |
| photoHint | Photos: PNG, JPEG or WebP, under 2 MB. Location data is stripped. | Picha: PNG, JPEG au WebP, chini ya MB 2. Data ya mahali huondolewa. | studio | html |
| upload | Upload | Pakia | studio | js |
| photoSaved | Photo saved. | Picha imehifadhiwa. | studio | js |
| photoAfterSave | Save the work first, then add its photo. | Hifadhi kazi kwanza, kisha weka picha yake. | studio | js |
| mpesaLater | Optional now. Add it in Settings and the first payment confirms it. | Si lazima sasa. Iongeze kwenye Mipangilio na malipo ya kwanza yataithibitisha. | studio | html |
| settle | How buyers pay you | Wanunuzi wakulipe vipi | studio | html |
| settleMpesa | M-Pesa (1% rail fee) | M-Pesa (ada ya asilimia 1) | studio | html |
| settleSats | Sats to my own wallet (no fee) | Sats kwenye pochi yangu (bila ada) | studio | html |
| lnaddr | Your Lightning address | Anwani yako ya Lightning | studio | html |
| lnaddrHint | Free at Blink, WoS or Alby. No ID needed. | Bure kwa Blink, WoS au Alby. Hakuna kitambulisho kinachohitajika. | studio | html |
| savings | Kept | Umebakiwa | studio | html |
| savingsLine | direct sales kept you extra to date, versus a typical gallery half | mauzo ya moja kwa moja yamekupunza ziada hadi sasa, dhidi ya nusu ya kawaida ya gallery | studio | js |
| billing | Till fee | Ada ya till | studio | html |
| billPay | Pay | Lipa | studio | js |
| billClaim | I sent it | Nimetuma | studio | html |
| billHash | Payment hash (from your wallet) | Hash ya malipo (kutoka pochi yako) | studio | html |
| billWalletNote | Node offline: send the exact sats to the address shown, then paste the hash. | Nodi haipatikani: tuma sats kamili kwa anwani iliyoonyeshwa, kisha bandika hash. | studio | html |
| copyBill | Copy invoice | Nakili ankara | studio | html |
| billNone | No fees due. | Hakuna ada. | studio | js |
| billPaid | Paid | Imelipwa | studio | js |
| billPending | Pending check | Inasubiri ukaguzi | studio | js |
| billReceipt | Receipt | Risiti | studio | js |
| billOverdue | Overdue | Imechelewa | studio | js |
| billCredit | credit | akiba | studio | js |
| agree1 | I agree to the | Nakubali | studio | html |
| agree2 | terms | masharti | studio | html |
| agreeFirst | Tick 'I agree' to the terms first. | Weka tiki 'Nakubali' masharti kwanza. | studio | js |
| helpIs | Help | Msaada | studio | html |
| helpLink | Questions and answers | Maswali na majibu | studio | html |
| registerBtn | Register this number | Sajili nambari hii | studio | html |
| havePin | Already registered? Log in | Umeshajisajili? Ingia | studio | html |
| login | Log in | Ingia | studio | html |
| loginBtn | Log in | Ingia | studio | html |
| names | Names | Majina | studio | html |
| save | Save | Hifadhi | studio | html |
| prefs | Display | Muonekano | studio | html |
| currency | Currency | Sarafu | studio | html |
| language | Language | Lugha | studio | html |
| newPin | New PIN | PIN mpya | studio | html |
| setPin | Set PIN | Weka PIN | studio | html |
| history | History | Historia | studio | html |
| signout | Sign out | Toka | studio | html |
| confirmed | Confirmed M-Pesa name | Jina la M-Pesa limethibitishwa | studio | js |
| notConfirmed | M-Pesa name not yet confirmed | Jina la M-Pesa halijathibitishwa | studio | js |
| secureNote | The first payment secures this number. | Malipo ya kwanza yatailinda nambari hii. | studio | js |
| verifyHint | Type it exactly as M-Pesa shows it. The first payment confirms it. | Andika kama M-Pesa inavyoonyesha. Malipo ya kwanza yatalithibitisha. | studio | js |
| saved | Saved. | Imehifadhiwa. | studio | js |
| histEmpty | No payments yet. | Hakuna malipo bado. | studio | js |
| received | Received | Imepokelewa | studio | js |
| waiting | Waiting | Inasubiri | studio | js |
| failed | Failed | Imeshindikana | studio | js |
| sent | Sent. | Imetumwa. | studio | js |
| sentTo | Sent to | Imetumwa kwa | studio | js |
| confirmWith | Confirm receipt with the buyer directly. | Thibitisha kupokea moja kwa moja. | studio | js |
| payerFee | Payer covered | Mlipaji alilipa | studio | js |
| pctNote | (1%) | (asilimia 1) | studio | js |
| quotedWord | Quoted | Bei | studio | js |
| landedWord | received | zimefika | studio | js |
| histWallet | Paid from a wallet in sats. The payout partner's 1% came out of the shillings. | Imelipwa kutoka pochi kwa sats. Asilimia 1 ya mshirika wa malipo ilitoka kwenye shilingi. | studio | js |
| noConn | No connection. Try again. | Hakuna mtandao. Jaribu tena. | studio | js |
| tryAgain | Something went wrong. Try again. | Kuna tatizo. Jaribu tena. | studio | js |
| offlineNote | Offline. Showing saved data. | Nje ya mtandao. Inaonyesha data iliyohifadhiwa. | studio | html |
| pngFail | PNG failed. Try again. | PNG imeshindikana. Jaribu tena. | studio | js |
| forgotPin | Forgot your PIN? Ask art help to reset it. | Umesahau PIN? Omba msaada wa sanaa uiweke upya. | studio | html |
| messages | Messages | Ujumbe | studio | html |
| msgHint | Buyer questions, newest first. Buyers stay nameless: answer here, never ask for their number. | Maswali ya wanunuzi, mapya kwanza. Wanunuzi hawajulikani: jibu hapa, usiombe nambari yao. | studio | html |
| msgEmpty | No questions yet. | Hakuna maswali bado. | studio | js |
| reply | Reply | Jibu | studio | both |
| answer | Answer | Jibu | studio | html |
| send | Send | Tuma | studio | html |
| back | Back | Rudi | studio | html |
| answering | Answering | Unamjibu | studio | js |
| msgKeys | Message address | Anwani ya ujumbe | studio | html |
| msgKeysHint | Buyer questions arrive at this address. New address ends old threads: use it when strangers bother you. | Maswali ya wanunuzi hufika kwenye anwani hii. Anwani mpya humaliza mazungumzo ya zamani: itumie wageni wakikusumbua. | studio | html |
| newAddress | New address | Anwani mpya | studio | html |
| buyerPage | Buyer page | Ukurasa wa mnunuzi | studio | html |
| addFirstWork | Add your first work | Weka kazi yako ya kwanza | studio | html |
| copy | Copy | Nakili | studio | both |
| copied | Copied. | Imenakiliwa. | studio | js |

## 2. Buyer page keys (`art/pay.html`, `art/pay.js`, shared core)

| Key | EN | SW | Page | Shows |
| loading | Loading… | Inapakia… | pay | js |
| works | Works | Kazi | pay | html |
| pay | Pay | Lipa | pay | html |
| honest | Mchoro holds no money. M-Pesa sales convert sats for a 1% rail fee. Sats sales go straight to the artist. | Mchoro haishiki pesa. Mauzo ya M-Pesa hubadilisha sats kwa ada ya asilimia 1. Mauzo ya sats huenda moja kwa moja kwa msanii. | pay | html |
| helpIs | Help | Msaada | pay | html |
| learnAsk | New to Bitcoin? | Mpya kwa Bitcoin? | pay | html |
| learnLink | Learn more | Jifunze zaidi | pay | html |
| newPayment | New payment | Malipo mapya | pay | html |
| receive | Artist receives | Msanii atapokea | pay | js |
| artistGets | goes to the artist in full | huenda kwa msanii kikamilifu | pay | dead |
| scanWith | Scan with your wallet | Skani na pochi yako | pay | html |
| copy | Copy | Nakili | pay | html |
| copied | Copied. | Imenakiliwa. | pay | js |
| openWallet | Open in wallet | Fungua kwenye pochi | pay | html |
| waitingPay | Waiting for payment… | Inasubiri malipo… | pay | js |
| stillWaiting | Still waiting. | Bado inasubiri. | pay | js |
| checkAgain | Check again | Angalia tena | pay | js |
| pickOther | Pick another work | Chagua kazi nyingine | pay | html |
| moreArtists | More artists | Wasanii wengine | pay | html |
| paid | Paid | Imelipwa | pay | js |
| paidRecv | Artist received | Msanii alipokea | pay | js |
| failedPay | Payment failed. Pick another work. | Malipo yameshindikana. Chagua kazi nyingine. | pay | js |
| tandoFee | Conversion fee | Ada ya kubadilisha | pay | js |
| about | about | takriban | pay | js |
| pctNote | (1%) | (asilimia 1) | pay | js |
| youPaid | You paid | Umelipa | pay | js |
| satsUnit | sats | sats | pay | js |
| afterPayNote | After paying, the artist's M-Pesa message confirms it. | Baada ya kulipa, ujumbe wa M-Pesa wa msanii ndio uthibitisho. | pay | js |
| unknownQr | This QR code is unknown. | Msimbo huu haujulikani. | pay | js |
| noWorks | This studio has no works yet. Ask the artist. | Studio hii haina kazi bado. Muulize msanii. | pay | js |
| tryLater | Try again in a minute. | Jaribu tena baada ya dakika moja. | pay | js |
| confirmed | Confirmed M-Pesa name | Jina la M-Pesa limethibitishwa | pay | dead |
| notConfirmed | M-Pesa name not yet confirmed | Jina la M-Pesa halijathibitishwa | pay | dead |
| noConn | No connection. Try again. | Hakuna mtandao. Jaribu tena. | pay | js |
| tryAgain | Something went wrong. Try again. | Kuna tatizo. Jaribu tena. | pay | js |
| rateDown | The sats price is unavailable. Try again in a minute. | Bei ya sats haipatikani. Jaribu tena baada ya dakika moja. | pay | js |
| sentTitle | Sent to the artist | Imetumwa kwa msanii | pay | js |
| sentSub | Confirm receipt with them directly. | Thibitisha kupokea moja kwa moja. | pay | js |
| keptLine | Direct sale: about KSh kept with the artist instead of a typical gallery cut. | Mauzo ya moja kwa moja: takriban KSh zimebaki kwa msanii badala ya kata ya kawaida ya gallery. | pay | js |
| fulfilIs | Delivery | Upokeaji | pay | js |
| satsApprox | about | takriban | pay | dead |
| ask | Ask the artist | Muulize msanii | pay | html |
| askTitle | Ask the artist | Muulize msanii | pay | html |
| askHint | No account, no number. Your question travels sealed; only the artist opens it. | Hakuna akaunti, hakuna nambari. Swali lako husafiri limefungwa; msanii pekee hulifungua. | pay | html |
| question | Question | Swali | pay | html |
| send | Send | Tuma | pay | html |
| backToWorks | Back to works | Rudi kwenye kazi | pay | html |
| youAsked | You asked | Uliuliza | pay | js |
| artistSaid | The artist answered | Msanii alijibu | pay | js |
| sentQ | Sent. Answers arrive on this phone. | Imetumwa. Majibu hufika kwenye simu hii. | pay | js |
| noNpub | This artist cannot take questions yet. | Msanii huyu hawezi kupokea maswali bado. | pay | dead |

## 3. Server errors shown in Kiswahili (`SW_ERR` merged from core and face)

| Key | EN | SW | Page | Shows |
| swerr-wrongpin | Wrong number or PIN. | Nambari au PIN si sahihi. | studio | static |
| swerr-lock15 | Wrong PIN. Try again in 15 minutes. | PIN si sahihi. Jaribu tena baada ya dakika 15. | studio | static |
| swerr-badphone | Enter an M-Pesa number, like 07XX XXX XXX. | Weka nambari ya M-Pesa, kama 07XX XXX XXX. | studio | static |
| swerr-full | Studios are full for now. | Studio zimejaa kwa sasa. | studio | static |
| swerr-payout | The payout service isn't reachable right now. Try again in a minute. | Huduma ya malipo haipatikani kwa sasa. Jaribu tena baada ya dakika moja. | studio | static |
| swerr-registered | That number is already registered. Log in on the studio phone. | Nambari hii imeshasajiliwa. Ingia kwenye simu ya studio. | studio | static |
| swerr-nosettle | That number isn't set up for M-Pesa delivery. | Nambari hii haijawekwa kupokea M-Pesa. | studio | static |
| swerr-pin6 | Choose a 6-digit PIN. | Chagua PIN ya tarakimu 6. | studio | static |
| swerr-hour | Too many attempts. Try again in an hour. | Majaribio yamezidi. Jaribu tena baada ya saa moja. | studio | static |
| swerr-signin | Sign in again on the studio phone. | Ingia tena kwenye simu ya studio. | studio | static |
| swerr-wait | Too many wrong PINs. Try again in {N} minutes. | PIN zisizo sahihi zimezidi. Jaribu tena baada ya dakika {N}. | studio | template |

## 4. Terms page (`art/terms.html`, one bilingual page)

| Key | EN | SW | Page | Shows |
| terms-back | Back to Mchoro | (missing) | terms | static |
| terms-title | Studio terms (pilot) | Masharti ya studio (majaribio) | terms | static |
| terms-t1 | Mchoro never holds money and is not a wallet. It shows your pay page and QR code to buyers. | Sanaa haishiki pesa wala sio pochi. Inaonyesha ukurasa wako wa malipo na msimbo wa QR kwa wanunuzi. | terms | static |
| terms-t2 | On M-Pesa settlement, Tando (bitcoin.co.ke) converts the sats into M-Pesa for a 1% fee, paid by the buyer on top of your shillings. On sats settlement, buyers pay your own Lightning address and Mchoro touches nothing at all. | Kwa malipo ya M-Pesa, Tando (bitcoin.co.ke) hubadilisha sats kuwa M-Pesa kwa ada ya asilimia 1, inayolipwa na mnunuzi juu ya shilingi zako. Kwa malipo ya sats, wanunuzi hulipa anwani yako ya Lightning na Sanaa haigusi chochote. | terms | static |
| terms-t3 | Delivery of the work is between you and the buyer, as your fulfil line states it. Payments, refunds and failed payments are between the buyer, the rail and M-Pesa. Mchoro cannot refund or reverse a payment. | Uwasilishaji wa kazi ni kati yako na mnunuzi, kama mstari wako wa upokeaji unavyosema. Malipo, marejesho na malipo yaliyoshindikana ni kati ya mnunuzi, njia ya malipo na M-Pesa. Sanaa haiwezi kurejesha au kubatilisha malipo. | terms | static |
| terms-t4 | Receipts name the work bought and form a first-sale record. Kept-extra figures compare against a typical gallery half and are estimates, not promises. | Risiti hutaja kazi iliyonunuliwa na huwa kumbukumbu ya mauzo ya kwanza. Takwimu za ziada zilizobaki zinalinganishwa na nusu ya kawaida ya gallery na ni makadirio, sio ahadi. | terms | static |
| terms-t5 | Any month with a completed sale raises one flat till fee, invoiced in sats and payable on our node or to our wallet address. Fourteen days to pay; then buyer pages pause until paid. Quiet months cost nothing, ever. Duplicates become credit, never refunds. | Kila mwezi wenye mauzo yaliyokamilika hutoza ada moja ya till, kwa ankara ya sats inayolipwa kwenye nodi yetu au anwani yetu ya pochi. Siku kumi na nne kulipa; kisha kurasa za wanunuzi husimama hadi ulipe. Miezi bila mauzo haigharimu chochote, kamwe. Malipo ya ziada huwa akiba, sio marejesho. | terms | static |
| terms-t6 | This is a pilot: Mchoro may stop. If it stops, your Tando address and your own Lightning address keep working, because money never passes through Mchoro. | Huu ni mpango wa majaribio: Sanaa ni bure na unaweza kusimama. Ukisimama, anwani yako ya Tando na anwani yako ya Lightning zinaendelea kufanya kazi, kwa sababu pesa haipitii Sanaa kamwe. | terms | static |
| terms-privtitle | Privacy notice | Taarifa ya faragha | terms | static |
| terms-priv1 | Mchoro stores your M-Pesa number, your artist and M-Pesa names, your bio and works, and your payment records: amount, shillings, payment hash, M-Pesa code and time. Nothing about who pays you is stored, because it is never asked for. | Sanaa huhifadhi nambari yako ya M-Pesa, majina yako ya msanii na ya M-Pesa, wasifu na kazi zako, na rekodi za malipo yako: kiasi, shilingi, hash ya malipo, kodi ya M-Pesa na muda. Hakuna taarifa kuhusu anayekulipa inayohifadhiwa, kwa sababu haiulizwi kamwe. | terms | static |
| terms-priv2 | These records run your history, your kept totals and your receipts. | Rekodi hizi zinaendesha historia yako, jumla zako zilizobaki na risiti zako. | terms | static |
| terms-priv3 | To close your account and delete your names, number and works, message the help contact shown in the app. Payment records are kept for the books. | Kufunga akaunti yako na kufuta majina, nambari na kazi zako, mtumie ujumbe anwani ya msaada iliyo kwenye programu. Rekodi za malipo huhifadhiwa kwa vitabu. | terms | static |
| terms-priv4 | Your artist name, bio, works and work photos appear in the public gallery so buyers can find you. Your number and keys never do. | Jina lako la msanii, wasifu, kazi na picha zako huonekana kwenye ghala ya wazi ili wanunuzi wakupate. Nambari na funguo zako kamwe. | terms | static |
| terms-version | Version 2026-12-13. | (missing) | terms | static |

## 5. English-only hardcoded strings (no Kiswahili yet)

| Key | EN | SW | Page | Shows |
| print-bitcoin | bitcoin | (missing) | studio | static |
| print-accepted | Accepted here | (missing) | studio | static |
| print-scan | Scan to pay | (missing) | studio | static |
| print-fine | Any Lightning wallet · Artist gets M-Pesa or sats | (missing) | studio | static |
| qr-aria | QR: {shop} | (missing) | studio | template |
| qr-aria-initial | Artist QR code | (missing) | studio | static |
| pay-line | Pay with Bitcoin Lightning | (missing) | studio | static |
| noscript-studio | Mchoro needs JavaScript. | (missing) | studio | static |
| ph-bio | Painter in Kisumu | (missing) | studio | static |
| aria-home | Altradits home | (missing) | studio | static |
| aria-messages | Messages | (missing) | studio | static |
| aria-fee | Fee invoice | (missing) | studio | static |
| title-studio | Mchoro: sell your work worldwide, receive M-Pesa | (missing) | studio | static |
| desc-studio | A personal storefront for artists. Buyers anywhere pay in sats over Lightning. The artist receives M-Pesa, or sats straight to their own wallet. | (missing) | studio | static |
| desc-studio-short | A personal storefront for artists. Buyers anywhere pay in sats over Lightning. | (missing) | studio | static |
| imgalt-studio | Mchoro storefront. Sell your work worldwide. altradits.com/art | (missing) | studio | static |
| kind-music | music | (missing) | studio | static |
| kind-film | film | (missing) | studio | static |
| kind-art | art | (missing) | studio | static |
| kind-photo | photo | (missing) | studio | static |
| kind-fashion | fashion | (missing) | studio | static |
| kind-words | words | (missing) | studio | static |
| kind-craft | craft | (missing) | studio | static |
| kind-stage | stage | (missing) | studio | static |
| kind-other | other | (missing) | studio | static |
| noscript-pay | Paying needs JavaScript. | (missing) | pay | static |
| aria-invoice | Lightning invoice | (missing) | pay | static |
| aria-thread | Thread | (missing) | pay | static |
| aria-works | Works | (missing) | pay | static |
| title-pay | Buy the work · Mchoro | (missing) | pay | static |
| desc-pay | Pick a work and pay the artist in sats over Lightning. The artist receives M-Pesa, or sats straight to their own wallet. | (missing) | pay | static |
| desc-pay-short | Pick a work and pay the artist in sats over Lightning. | (missing) | pay | static |
| imgalt-pay | Mchoro storefront. Buy the work. altradits.com/art | (missing) | pay | static |
| title-terms | Mchoro studio terms | (missing) | terms | static |
| desc-terms | Mchoro studio terms and privacy notice, in English and Kiswahili. | (missing) | terms | static |
| imgalt-terms | Mchoro storefront. Studio terms. altradits.com/art/terms | (missing) | terms | static |
| dm-nolibrary | The message library did not load. Reload the page. | (missing) | pay | static |
| dm-empty | Write the question first. | (missing) | pay | static |
| dm-toolong | Keep it under {N} characters. | (missing) | pay | template |
| dm-locked | The saved identity would not open. Ask again. | (missing) | pay | static |
| dm-nostore | This browser would not keep the identity. Try again. | (missing) | pay | static |
| dm-badaddr | The artist address is not valid. | (missing) | pay | static |
| dm-noseal | The question would not seal. Try again. | (missing) | pay | static |
| dm-norelay | No relay took the question. Try again. | (missing) | pay | static |

## Flags: missing or mismatched keys

F1. Closed by the till-core split: `sent` is defined once per
language now, and the suite asserts zero duplicates. It used to be
defined twice in `art/app.js` (`Sent` versus `Sent.`); the single
kept pair renders for both the History status and the reply
confirmation. Kept here so the duplicate is never reintroduced.

F2. The register form fallback for `mpesaName` in `art/index.html`
reads `M-Pesa name, exactly as M-Pesa shows it`, while the language
table and the settings form read `M-Pesa name (as M-Pesa shows it)`.
Before JavaScript runs, the two forms disagree. Pick one.

F3. Five buyer keys exist in both languages but never render:
`artistGets`, `confirmed`, `notConfirmed`, `satsApprox`, `noNpub`.
The buyer verified mark element (`pay-mark`) is also never filled, so
buyers never see the confirmed name state. Either wire them up or drop
them; reviewers should still check the SW wording in case they return.

F4. The terms SW side calls the product `Sanaa` in 6 spots where the
EN side says `Mchoro`. If the product is Mchoro in both languages,
all 6 need the same name.

F5. Terms SW term 6 adds `ni bure` (is free), which the EN term 6
does not claim. Either the EN side gains the free claim or the SW
side drops it.

F6. `Back to Mchoro` and `Version 2026-12-13.` have no SW version.
The terms page is one bilingual page, so one link serves both sides;
confirm that is fine.

F7. All 8 buyer message errors (`dm-*` rows) are English only, with
no SW path. They show on the buyer ask view, in both language modes.

F8. The printed card lines (`print-*` rows) are English only. The
card is printed and handed out, so it may need a SW side or a
bilingual layout.

F9. Titles, descriptions, image alts and aria labels (`title-*`,
`desc-*`, `imgalt-*`, `aria-*`, `qr-aria-*` rows) are English only.
Some are never translated on this site (meta rows stay English
everywhere); confirm which ones Baraza wants in Kiswahili.

F10. The bio example `Painter in Kisumu` and the `Pay with Bitcoin
Lightning` line are English only, with no SW equivalent.

F11. The 9 work kind names (`kind-*` rows) show in English in the
works editor in both language modes.

F12. Any server error outside table 3 stays English in SW mode by
design (`swErr` passes it through). On the buyer page, two server
reasons can also show untranslated: `Studios aren't open yet.` and
`Too many requests.` Widening SW cover is follow-up work in `api/`.

## Not translated by design

Brand names (Mchoro, Altradits), currency codes (KES, USD, EUR, UGX,
TZS), the EN and SW toggle, the language names (English, Kiswahili),
the neutral examples (`07XX XXX XXX`, `you@wallet.example`), symbols
(✓, …), and the `www.altradits.com` card line need no translation.

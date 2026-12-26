/* Ndalashi: mobile-first Bitcoin point of sale.
   Tap items on the shelf to add them to the basket (live count badge on
   Sell), open Sell for the basket checkout, and tap Pay to accept
   Lightning directly on this phone through the integrated Spark wallet.
   Keys stay local on the device; Ndalashi only ever receives. */
"use strict";
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/ndalashi/sw.js").then((reg) => {
  // Background updates: check every minute, on focus, and on return to the
  // tab. The till never reloads itself mid-sale; a ready update applies on
  // the next load instead of interrupting a queue.
  const check = () => { reg.update().catch(() => {}); };
  setInterval(check, 60_000);
  window.addEventListener("focus", check);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
}).catch(() => {});

const $ = Till.$;
const kesFmt = Till.kesFmt;

const FACE_STR = {
  en: {
    catalogue: "Catalogue",
    ordersTab: "Orders",
    stockTab: "Stock",
    addStockTitle: "Add Stock",
    totalSalesTitle: "Total Sales",
    items: "Items",
    sales: "Sales",
    quickAmount: "+ Amount",
    quickSale: "Quick sale",
    amount: "Amount",
    pay: "Pay",
    edit: "Edit",
    done: "Done",
    back: "Back",
    clear: "Clear",
    totalLabel: "Total",
    eachWord: "each",
    pickItems: "Pick items",
    itemWord: "item",
    itemsWord: "items",
    emptyTitle: "Ready to sell",
    emptySub: "Add items to tap into an order, or charge an amount right away.",
    basketEmptyTitle: "No active order",
    basketEmptySub: "Tap items in Catalogue to build an order, or charge a quick amount.",
    chargeAmount: "Charge an amount",
    addFirstItem: "Add your first item",
    searchItems: "Search items",
    noMatch: "No matching items.",
    scan: "Scan",
    scanFail: "Camera scan is not available here.",
    scanUnknown: "New barcode. Add name and price below.",
    newItem: "+ Add",
    closeForm: "Done",
    itemName: "Item name",
    price: "Price (KSh)",
    stock: "Stock",
    code: "Barcode (optional)",
    saveItem: "Save item",
    saveShort: "Save",
    cancel: "Cancel",
    itemErr: "Enter a name, price, and stock of 0 or more.",
    shelfValue: "Shelf value",
    lowStock: "Low",
    outStock: "Out",
    basketStockErr: "Not enough in stock.",
    setPrice: "Set",
    restock: "+ Stock",
    removeItem: "Remove",
    qty: "Qty",
    preparingPay: "Preparing payment...",
    waitingPay: "Waiting for payment...",
    stillWaiting: "Still waiting.",
    checkAgain: "Check again",
    failedPay: "Payment expired or failed. Try again.",
    tryAgainBtn: "Try again",
    pinAsk: "Enter PIN to continue",
    unlock: "Unlock",
    pinErr: "Wrong PIN. Try again.",
    copy: "Copy",
    copied: "Copied.",
    openWallet: "Open wallet",
    paid: "Paid",
    newSale: "New sale",
    noSales: "No sales yet. Completed payments appear here.",
    todayLabel: "Today",
    expCsv: "CSV",
    expPdf: "PDF",
    recoveryBackup: "Recovery backup",
    backupBook: "Export book",
    restoreBook: "Restore book",
    restoreConfirm: "Replace items and sales on this phone with this backup file? This cannot be undone.",
    backupBad: "That file is not a Ndalashi backup.",
    backupNudge: "Back up your till so you never lose received funds.",
    backupShort: "Back up",
    backupIntro: "Write these 12 words on paper and store them safely. Anyone with these words can move received funds.",
    backupNotReady: "Backup words are created automatically on your first payment, or you can create them now.",
    prepareBackup: "Create backup now",
    wordsSavedBtn: "I wrote them down",
    wordsSavedOk: "Backup marked saved.",
    manageFundsLink: "Manage or send funds on this phone",
    satsUnit: "sats",
    noConn: "No connection. Try again.",
    tryAgain: "Something went wrong. Try again.",
    badAmount: "Enter an amount above 0.",
    checkoutOff: "Checkout is not enabled right now.",
    refresh: "Refresh",
    shopOffline: "Shop offline",
    shopOnline: "Online",
    publishBtn: "Publish",
    manageBtn: "Manage",
    shareBtn: "Share",
    shareWhatsApp: "Share catalogue on WhatsApp",
    shareCatalogueText: "Order from our catalogue:",
    shareItemText: "Order here:",
    shareCopied: "Copied! Paste in WhatsApp.",
    openMapPin: "Open location pin",
    shopNameLabel: "Shop name",
    shopTownLabel: "Town (optional)",
    riderFeeLabel: "Delivery est. (KSh)",
    publishCatalogue: "Publish Catalogue",
    takeOffline: "Take offline",
    publishing: "Publishing...",
    publishedOk: "Catalogue is live for buyers.",
    unpublishedOk: "Shop taken offline.",
    shopListingsBtn: "Show listings on this wallet",
    noWalletListings: "No listings point at this wallet yet.",
    needShopName: "Enter your shop name first.",
    buyerOrdersTitle: "Buyer orders",
    ordNew: "New",
    ordAccepted: "Waiting payment",
    ordPaid: "Paid",
    ordReady: "Ready",
    ordOut: "Out for delivery",
    ordDone: "Completed",
    ordDeclined: "Declined",
    ordExpired: "Expired",
    ordReleased: "Released",
    acceptOrder: "Accept",
    declineOrder: "Decline",
    checkPayBtn: "Check payment",
    notPaidYet: "Payment not received yet.",
    waitingBuyerPay: "Invoice sent. Waiting for buyer payment automatically...",
    makingOrderInvoice: "Preparing order invoice...",
    releaseOrder: "Release",
    shopLiveWordsNote: "Your shop is live! Write down these 12 recovery words now and keep them safe.",
    stockWordsNudge: "Write down your 12 recovery words to keep your shop keys safe.",
    viewWordsBtn: "View words",
    readyPickup: "Ready for pickup",
    sendRider: "Assign & ship",
    completeOrder: "Mark delivered",
    collectedOrder: "Collected",
    riderPlaceholder: "Rider or courier name",
    riderPhonePlaceholder: "Rider phone (optional)",
    receiptTitle: "Receipt",
    viewReceiptBtn: "Receipt",
    newPaidAlert: "New paid order received",
    pickupWord: "Pickup",
    deliveryWord: "Delivery",
    pickupCodeShort: "Code",
    walletBtn: "Wallet",
    shopsLinkBtn: "Shops",
    wordsShort: "Words",
    msgRiderBtn: "Message rider",
    callRiderBtn: "Call rider",
    msgBuyerBtn: "Message buyer",
    callBuyerBtn: "Call buyer",
    confirmedByBuyer: "Confirmed by buyer",
    needStockToPublish: "Add at least one item in Stock before publishing.",
    handoverCodeLabel: "Handover code",
    ordersPinNudge: "Wallet locked. Unlock to load online orders.",
    ordersPinAsk: "Enter wallet PIN to load online orders",
    receiveBtn: "Receive",
    sendBtn: "Send",
    historyTitle: "History",
    amountSats: "Amount (sats)",
    makeInvoice: "Invoice",
    sendToLabel: "Invoice or address",
    reviewSend: "Pay",
    checkingFee: "Checking fee...",
    confirmSend: "Confirm send",
    sending: "Sending...",
    sentOk: "Payment sent.",
    noWalletTx: "No wallet transactions yet.",
    txReceived: "Received",
    txSent: "Sent",
    feeWord: "Fee",
    needDest: "Paste a Lightning invoice or address.",
    needSats: "Enter an amount in sats.",
    invoiceReady: "Invoice ready.",
    clearDataBtn: "Clear data",
    clearDataTitle: "Clear shop data",
    clearDataProtected: "Paid sales and wallet transactions cannot be cleared.",
    clearBasketOpt: "Clear active basket",
    clearStockOpt: "Clear all stock items",
    clearShopOpt: "Clear shop details & listing",
    clearAllOpt: "Clear all shop data",
    tapAgainConfirm: "Tap again to confirm",
    clearedOk: "Cleared. Paid sales and wallet transactions were kept.",
    calcInsert: "Insert total",
    calcAdd: "Add",
    calcReplace: "Replace",
    calcPromptMsg: "Quick sale has {cur}. Add {val} or replace?",
    calcErr: "Check the calculation and try again.",
    chooseLnTitle: "Choose your Lightning address",
    chooseLnSub: "Pick a name for your address to receive and send sats easily.",
    confirmAddrBtn: "Confirm address",
    claimingAddr: "Confirming...",
    addrConfirmed: "Address ready",
    badLnName: "Use 3 to 30 letters, numbers, dot, underscore, or hyphen.",
    sendSatsBtn: "Send sats",
    openWalletBtn: "Open wallet",
    pasteBtn: "Paste",
    maxBtn: "Max",
    availLabel: "Available",
    balLabel: "Balance",
    recentLabel: "Recent",
    pasteFail: "Clipboard unavailable. Paste manually.",
    posBtn: "POS",
    ownerWalletBtn: "Owner wallet",
    ownerUnlockTitle: "Owner unlock",
    ownerUnlockIntro: "Enter your 12 recovery words to unlock the shop wallet and switch between Wallet and POS.",
    ownerWordsLabel: "12 recovery words",
    unlockWalletBtn: "Unlock wallet",
    unlockingWallet: "Unlocking...",
    showBtn: "Show",
    hideBtn: "Hide",
    hideWalletStaffBtn: "Hide wallet for staff",
    hideWalletNote: "Staff can keep taking payments into your wallet, but cannot open it or send sats. Only your 12 words unlock it again.",
    confirmHideWallet: "Hide wallet",
    walletHiddenOk: "Wallet hidden. Staff mode active.",
    needWordsAndAddr: "Save your 12 words and confirm your Lightning address before hiding the wallet.",
    wrongOwnerWords: "Those 12 words do not match this shop's owner account.",
    dashboardBtn: "Dashboard",
    dashboardTitle: "Owner Dashboard",
    dashOverviewTab: "Overview",
    dashTeamTab: "Team & Roles",
    lowAlarmsTitle: "Low-stock alarms",
    noLowAlarms: "All items are above their restock level.",
    salesByEmpTitle: "Sales by employee",
    recentActivityTitle: "Recent activity",
    noActivityYet: "No activity yet.",
    branchSetupTitle: "Industry template & branch",
    industryLabel: "Industry template",
    branchNameLabel: "Branch name",
    saveSetupBtn: "Save setup",
    setupSavedOk: "Branch setup saved.",
    addEmpTitle: "Add employee",
    empNameLabel: "Name",
    empPinLabel: "PIN (4 to 6 digits)",
    empRoleLabel: "Role",
    empRightsLabel: "Allowed duties",
    addEmpBtn: "Add employee",
    teamListTitle: "Employees",
    soleOwnerNote: "Sole proprietor mode. Add an employee anytime to delegate POS duties.",
    customRoleOpt: "Custom role",
    activeBadge: "Active",
    pausedBadge: "Paused",
    pauseEmpBtn: "Pause",
    resumeEmpBtn: "Resume",
    noRights: "No duties assigned",
    staffSwitchBtn: "Staff",
    staffPinTitle: "Staff PIN",
    staffPinSub: "Enter your 4 to 6 digit employee PIN to open your assigned POS duties.",
    staffPinLabel: "Employee PIN",
    ownerModeBtn: "Switch to Owner",
    ownerLabel: "Owner",
    badStaffPin: "PIN must be 4 to 6 digits.",
    wrongStaffPin: "Wrong or paused employee PIN.",
    needEmpName: "Enter the employee's name.",
    needEmpRight: "Select at least one duty for this employee.",
    reorderAtLabel: "Restock alarm at",
    reorderQtyLabel: "Restock qty",
    supplierLabel: "Supplier",
    noSupplierOpt: "No supplier",
    basketSegLabel: "Basket",
    onlineSegLabel: "Online",
    dashRestockTab: "Restock",
    poOutTitle: "Restock orders sent",
    poInTitle: "Supplier inbox (incoming requests)",
    suppliersTitle: "Suppliers",
    supNameLabel: "Supplier name",
    supEmailLabel: "Email (for alerts)",
    supLnLabel: "Ndalashi handle",
    supAutoLabel: "Auto-notify supplier on low-stock alarm",
    addSupplierBtn: "Add supplier",
    noSuppliersYet: "Add a supplier with an email or Ndalashi address to automate restock alerts.",
    noRestockOut: "No restock orders sent yet.",
    noRestockIn: "No incoming restock requests from shops yet.",
    autoRestockBadge: "Auto",
    manualBadge: "Manual",
    poRequested: "Requested",
    poInvoiced: "Invoiced",
    poPaid: "Paid & confirmed",
    poDelivered: "Delivered",
    poDeclined: "Declined",
    emailedTag: "Email sent",
    payInvoiceBtn: "Pay invoice",
    receiveDeliveryBtn: "Receive delivery",
    deliveryAddedOk: "Stock updated",
    invoiceTotalPh: "Total KSh",
    acceptInvoiceBtn: "Accept & invoice",
    invoiceSentOk: "Lightning invoice sent",
    needSupplierInfo: "Enter supplier name and either an email or Ndalashi handle.",
    badEmail: "Enter a valid email address.",
    supplierSavedOk: "Supplier saved",
    restockNowBtn: "Restock",
    restockSentNote: "Restock requested",
    dashBranchesTab: "Branches",
    brandHqTitle: "Brand HQ & master catalog",
    brandNameLabel: "Brand name",
    royaltyPctLabel: "Royalty (%)",
    allowPriceOverrideLbl: "Allow branches to override prices",
    saveBrandBtn: "Save brand",
    syncMasterCatBtn: "Sync HQ catalog",
    masterCatCount: "HQ master catalog items",
    brandSavedOk: "Brand settings saved.",
    masterCatSynced: "HQ master catalog synced",
    newBranchTitle: "Create branch from template",
    ownershipLabel: "Ownership",
    companyOwnedOpt: "Company-owned",
    franchiseeOpt: "Franchisee (own keys)",
    createBranchBtn: "Create branch",
    branchesListTitle: "Branches",
    noBranchesYet: "Running as a single shop. Create a branch anytime from an industry template.",
    companyBadge: "Company",
    franchiseeBadge: "Franchise",
    todayLabel: "Today",
    activeBranchTag: "Active",
    switchBranchBtn: "Use branch",
    branchActiveOk: "Switched branch",
    invoiceRoyaltyBtn: "Invoice royalty",
    royaltyInvoicedOk: "Royalty invoice ready",
    royaltiesTitle: "Franchise royalties",
    payRoyaltyBtn: "Pay royalty",
    transfersTitle: "Inter-branch stock transfer",
    fromBranchLabel: "From branch",
    toBranchLabel: "To branch",
    qtyLabel: "Qty",
    transferBtn: "Transfer stock",
    noTransfersYet: "No transfers recorded yet.",
    needBranchName: "Enter a branch name.",
    branchCreatedOk: "Branch created",
    badTransferBranches: "Pick two different branches.",
    badTransferItem: "Enter an item name and quantity.",
    transferOk: "Stock transfer recorded",
    tierSupplierBadge: "Supplier POS",
    tierWholesalerBadge: "Wholesaler POS",
    tierManufacturerBadge: "Manufacturer POS",
    moqLabel: "Min order qty (MOQ)",
    tiersLabel: "Bulk tiers (qty:KSh)",
    routeZoneLabel: "Route / Zone",
    batchNoLabel: "Batch / Lot #",
    rawMaterialLbl: "Raw material (BOM ingredient)",
    rawTag: "Raw",
    tierTag: "tier",
    bulkTierApplied: "Bulk tier",
    belowMoqWarn: "Below MOQ",
    poDispatched: "Dispatched",
    dispatchPoBtn: "Dispatch & deduct",
    dispatchedOk: "Dispatched",
    cascadeTriggeredNote: "Upstream restock auto-sent",
    routeSheetTitle: "Route dispatch sheet",
    noRoutesYet: "Paid and dispatched retailer orders will group here by route.",
    unassignedRoute: "Unassigned route",
    unitsWord: "units",
    pickListTitle: "Warehouse pick-list (paid orders)",
    noPickListYet: "Paid wholesale orders waiting for dispatch appear here.",
    bomTitle: "Bill of materials (raw ingredients per unit)",
    finishedItemLabel: "Finished product",
    rawItemLabel: "Raw material",
    qtyPerUnitLabel: "Qty per unit",
    addBomBtn: "Add ingredient",
    noFinishedItems: "Add finished products in Stock first",
    noRawItems: "Mark raw materials in Stock first",
    noBomYet: "No raw-material ingredients linked to this product yet.",
    badBomInput: "Pick a finished product, a different raw material, and qty >= 1.",
    bomSavedOk: "BOM ingredient saved.",
    runBatchTitle: "Run production batch",
    batchQtyLabel: "Units produced",
    runBatchBtn: "Record production batch",
    noBatchesYet: "No production batches recorded yet.",
    producedTag: "Produced",
    badBatchInput: "Choose a finished product and batch quantity.",
    rawShortageErr: "Not enough raw materials",
    batchRecordedOk: "Batch recorded",
    faceSalonBadge: "Salon POS",
    faceGarageBadge: "Garage POS",
    faceRestaurantBadge: "Restaurant POS",
    facePharmacyBadge: "Pharmacy POS",
    faceFieldBadge: "Field Service",
    genericLabel: "Active ingredient / Generic",
    expiryLabel: "Expiry (YYYY-MM)",
    controlledLbl: "Controlled / Rx item",
    durationLabel: "Duration (min)",
    rxTag: "Rx",
    expiredTag: "Expired",
    expSoonTag: "Exp soon",
    pharmaFefoTitle: "Pharmacy FEFO expiry alerts",
    noExpiryAlerts: "No expired or near-expiry stock right now.",
    salonClientLabel: "Client / Service note (optional)",
    salonClientPh: "Grace · Knotless",
    stylistLabel: "Stylist / Staff",
    commPctLabel: "Commission (%)",
    salonCommTitle: "Staff commissions",
    noCommYet: "Paid salon services with assigned staff appear here.",
    commWord: "Comm",
    grossWord: "Gross",
    vehiclePlateLabel: "Vehicle plate / Asset #",
    vehiclePlatePh: "KDA 456B",
    jobNoteLabel: "Job notes (optional)",
    jobNotePh: "Brake pads + oil change",
    mechanicLabel: "Mechanic / Tech",
    saveJobCardBtn: "Save job card",
    garageJobsTitle: "Workshop job cards",
    tableQueueLabel: "Table / Queue #",
    tableQueuePh: "Table 4",
    modifiersLabel: "Modifiers / Takeaway",
    modifiersPh: "No onions, extra sauce",
    sendKitchenBtn: "Send to kitchen",
    kitchenTicketsTitle: "Kitchen tickets",
    fieldJobLabel: "Job / Client",
    fieldJobPh: "Pipe repair · Kilimani",
    fieldPinLabel: "Map pin or location",
    fieldPinPh: "https://maps.google.com/?q=... or landmark",
    saveFieldJobBtn: "Schedule field job",
    fieldJobsTitle: "Field jobs",
    needSvcRef: "Enter a plate, table, or job reference first.",
    startRepairBtn: "Start repair",
    startPrepBtn: "Start preparing",
    markReadyBtn: "Mark ready",
    markOnsiteBtn: "Arrived on site",
    markDoneBtn: "Complete job",
    proofNotePh: "Completion proof note (optional)",
    stQuoted: "Quoted",
    stRepairing: "Repairing",
    stPreparing: "Preparing",
    stOnsite: "On site",
    stReady: "Ready",
    stCompleted: "Completed",
    payTicketBtn: "Pay",
    noOpenTickets: "No open jobs or tickets right now.",
    qrPosterBtn: "Print counter QR poster (PDF)",
    qrPosterSub: "Scan to browse our catalogue and pay with Bitcoin Lightning",
    faceNgoBadge: "NGO / Program",
    projectCodeLabel: "Grant / Project code",
    ngoPurposeLabel: "Purpose / Location (optional)",
    ngoPurposePh: "School feeding · Kisumu",
    fieldOfficerLabel: "Field Officer / Handler",
    saveDistributionBtn: "Schedule distribution",
    markDispatchedBtn: "Mark dispatched",
    markDistributedBtn: "Mark distributed",
    ngoDistributionsTitle: "Scheduled distributions",
    ngoAuditTitle: "Grant / Project audit summary",
    unassignedProject: "General fund",
    noNgoAuditYet: "Settled program transactions grouped by Grant / Project code appear here.",
  },
  sw: {
    catalogue: "Orodha",
    ordersTab: "Oda",
    stockTab: "Stoki",
    addStockTitle: "Ongeza Stoki",
    totalSalesTitle: "Jumla ya Mauzo",
    items: "Bidhaa",
    sales: "Mauzo",
    quickAmount: "+ Kiasi",
    quickSale: "Uuzaji wa haraka",
    amount: "Kiasi",
    pay: "Lipa",
    edit: "Hariri",
    done: "Maliza",
    back: "Rudi",
    clear: "Futa",
    totalLabel: "Jumla",
    eachWord: "kila moja",
    pickItems: "Chagua bidhaa",
    itemWord: "bidhaa",
    itemsWord: "bidhaa",
    emptyTitle: "Tayari kuuza",
    emptySub: "Ongeza bidhaa za kugusa kwenye oda, au chaji kiasi sasa hivi.",
    basketEmptyTitle: "Hakuna oda sasa",
    basketEmptySub: "Gusa bidhaa kwenye Orodha kuunda oda, au chaji kiasi cha haraka.",
    chargeAmount: "Chaji kiasi",
    addFirstItem: "Ongeza bidhaa ya kwanza",
    searchItems: "Tafuta bidhaa",
    noMatch: "Hakuna bidhaa inayolingana.",
    scan: "Changanua",
    scanFail: "Kuchanganua na kamera hakupatikani hapa.",
    scanUnknown: "Kodi mpya. Weka jina na bei hapo chini.",
    newItem: "+ Ongeza",
    closeForm: "Maliza",
    itemName: "Jina la bidhaa",
    price: "Bei (KSh)",
    stock: "Stoki",
    code: "Baa(kodi), hiari",
    saveItem: "Hifadhi bidhaa",
    saveShort: "Hifadhi",
    cancel: "Ghairi",
    itemErr: "Weka jina, bei, na stoki kuanzia 0.",
    shelfValue: "Thamani ya stoki",
    lowStock: "Kidogo",
    outStock: "Imeisha",
    basketStockErr: "Stoki haitoshi.",
    setPrice: "Weka",
    restock: "+ Stoki",
    removeItem: "Ondoa",
    qty: "Idadi",
    preparingPay: "Inaandaa malipo...",
    waitingPay: "Inasubiri malipo...",
    stillWaiting: "Bado inasubiri.",
    checkAgain: "Angalia tena",
    failedPay: "Malipo yameshindikana au yameisha muda. Jaribu tena.",
    tryAgainBtn: "Jaribu tena",
    pinAsk: "Weka PIN kuendelea",
    unlock: "Fungua",
    pinErr: "PIN si sahihi. Jaribu tena.",
    copy: "Nakili",
    copied: "Imenakiliwa.",
    openWallet: "Fungua pochi",
    paid: "Imelipwa",
    newSale: "Uuzaji mpya",
    noSales: "Hakuna mauzo bado. Malipo yaliyokamilika yanaonekana hapa.",
    todayLabel: "Leo",
    expCsv: "CSV",
    expPdf: "PDF",
    recoveryBackup: "Nakala ya kurejesha",
    backupBook: "Hifadhi kitabu",
    restoreBook: "Rejesha kitabu",
    restoreConfirm: "Badili bidhaa na mauzo kwenye simu hii na faili hii? Hii haiwezi kurudiwa.",
    backupBad: "Faili hiyo si nakala ya Ndalashi.",
    backupNudge: "Hifadhi maneno ya kurejesha ili usipoteze fedha ulizopokea.",
    backupShort: "Hifadhi",
    backupIntro: "Andika maneno haya 12 kwenye karatasi na uyahifadhi salama. Yeyote mwenye maneno haya anaweza kuhamisha fedha.",
    backupNotReady: "Maneno ya kurejesha hutengenezwa kiotomatiki kwenye malipo ya kwanza, au unaweza kuyatengeneza sasa.",
    prepareBackup: "Tengeneza nakala sasa",
    wordsSavedBtn: "Nimeyaandika",
    wordsSavedOk: "Nakala imewekwa kuwa imehifadhiwa.",
    manageFundsLink: "Dhibiti au tuma fedha kwenye simu hii",
    satsUnit: "sats",
    noConn: "Hakuna mtandao. Jaribu tena.",
    tryAgain: "Kuna tatizo. Jaribu tena.",
    badAmount: "Weka kiasi zaidi ya 0.",
    checkoutOff: "Malipo hayajafunguliwa kwa sasa.",
    refresh: "Onyesha upya",
    shopOffline: "Duka halipo mtandaoni",
    shopOnline: "Mtandaoni",
    publishBtn: "Chapisha",
    manageBtn: "Dhibiti",
    shareBtn: "Shiriki",
    shareWhatsApp: "Shiriki orodha kwenye WhatsApp",
    shareCatalogueText: "Agiza kutoka orodha yetu:",
    shareItemText: "Agiza hapa:",
    shareCopied: "Imenakiliwa! Bandika kwenye WhatsApp.",
    openMapPin: "Fungua ramani",
    shopNameLabel: "Jina la duka",
    shopTownLabel: "Mji (hiari)",
    riderFeeLabel: "Usafirishaji (KSh)",
    publishCatalogue: "Chapisha Orodha",
    takeOffline: "Ondoa mtandaoni",
    publishing: "Inachapisha...",
    publishedOk: "Orodha iko wazi kwa wanunuzi.",
    unpublishedOk: "Duka limeondolewa mtandaoni.",
    shopListingsBtn: "Onyesha orodha za pochi hii",
    noWalletListings: "Hakuna orodha zinazoelekeza kwa pochi hii bado.",
    needShopName: "Weka jina la duka lako kwanza.",
    buyerOrdersTitle: "Oda za wanunuzi",
    ordNew: "Mpya",
    ordAccepted: "Inasubiri malipo",
    ordPaid: "Imelipwa",
    ordReady: "Tayari",
    ordOut: "Njiani",
    ordDone: "Imekamilika",
    ordDeclined: "Imekataliwa",
    ordExpired: "Imepitwa",
    ordReleased: "Imeachiliwa",
    acceptOrder: "Kubali",
    declineOrder: "Kataa",
    checkPayBtn: "Angalia malipo",
    notPaidYet: "Malipo hayajapokelewa bado.",
    waitingBuyerPay: "Ankara imetumwa. Inasubiri malipo ya mnunuzi kiotomatiki...",
    makingOrderInvoice: "Inaandaa ankara ya oda...",
    releaseOrder: "Achilia",
    shopLiveWordsNote: "Duka lako liko mtandaoni! Andika maneno haya 12 sasa na uyahifadhi salama.",
    stockWordsNudge: "Andika maneno yako 12 ya kurejesha ili kulinda funguo za duka lako.",
    viewWordsBtn: "Ona maneno",
    readyPickup: "Tayari kuchukua",
    sendRider: "Panga na tuma",
    completeOrder: "Imefika",
    collectedOrder: "Imechukuliwa",
    riderPlaceholder: "Jina la dereva",
    riderPhonePlaceholder: "Simu ya dereva (hiari)",
    receiptTitle: "Risiti",
    viewReceiptBtn: "Risiti",
    newPaidAlert: "Oda mpya iliyolipwa imepokelewa",
    pickupWord: "Chukua dukani",
    deliveryWord: "Uwasilishaji",
    pickupCodeShort: "Msimbo",
    walletBtn: "Pochi",
    shopsLinkBtn: "Maduka",
    wordsShort: "Maneno",
    msgRiderBtn: "Tuma ujumbe dereva",
    callRiderBtn: "Piga dereva",
    msgBuyerBtn: "Tuma ujumbe mnunuzi",
    callBuyerBtn: "Piga mnunuzi",
    confirmedByBuyer: "Imethibitishwa na mnunuzi",
    needStockToPublish: "Ongeza angalau bidhaa moja kwenye Akiba kabla ya kuchapisha.",
    handoverCodeLabel: "Msimbo wa kukabidhi",
    ordersPinNudge: "Pochi imefungwa. Fungua kupakia oda za mtandaoni.",
    ordersPinAsk: "Weka PIN ya pochi kupakia oda za mtandaoni",
    receiveBtn: "Pokea",
    sendBtn: "Tuma",
    historyTitle: "Historia",
    amountSats: "Kiasi (sats)",
    makeInvoice: "Ankara",
    sendToLabel: "Ankara au anwani",
    reviewSend: "Lipa",
    checkingFee: "Inakagua ada...",
    confirmSend: "Thibitisha kutuma",
    sending: "Inatuma...",
    sentOk: "Malipo yametumwa.",
    noWalletTx: "Hakuna miamala ya pochi bado.",
    txReceived: "Imepokelewa",
    txSent: "Imetumwa",
    feeWord: "Ada",
    needDest: "Bandika ankara ya Lightning au anwani.",
    needSats: "Weka kiasi kwa sats.",
    invoiceReady: "Ankara iko tayari.",
    clearDataBtn: "Futa data",
    clearDataTitle: "Futa data ya duka",
    clearDataProtected: "Mauzo yaliyolipwa na miamala ya pochi hayawezi kufutwa.",
    clearBasketOpt: "Futa kikapu cha sasa",
    clearStockOpt: "Futa bidhaa zote za stoki",
    clearShopOpt: "Futa maelezo ya duka na orodha",
    clearAllOpt: "Futa data yote ya duka",
    tapAgainConfirm: "Gusa tena kuthibitisha",
    clearedOk: "Imefutwa. Mauzo yaliyolipwa na miamala ya pochi yamehifadhiwa.",
    calcInsert: "Ingiza jumla",
    calcAdd: "Ongeza",
    calcReplace: "Badilisha",
    calcPromptMsg: "Uuzaji wa haraka una {cur}. Ongeza {val} au ubadilishe?",
    calcErr: "Angalia hesabu kisha jaribu tena.",
    chooseLnTitle: "Chagua anwani yako ya Lightning",
    chooseLnSub: "Chagua jina la anwani yako ili upokee na utume sats kwa urahisi.",
    confirmAddrBtn: "Thibitisha anwani",
    claimingAddr: "Inathibitisha...",
    addrConfirmed: "Anwani iko tayari",
    badLnName: "Tumia herufi au nambari 3 hadi 30.",
    sendSatsBtn: "Tuma sats",
    openWalletBtn: "Fungua pochi",
    pasteBtn: "Bandika",
    maxBtn: "Yote",
    availLabel: "Zilizopo",
    balLabel: "Salio",
    recentLabel: "Za hivi karibuni",
    pasteFail: "Ubao haupatikani. Bandika mwenyewe.",
    posBtn: "POS",
    ownerWalletBtn: "Pochi ya mmiliki",
    ownerUnlockTitle: "Fungua kwa mmiliki",
    ownerUnlockIntro: "Weka maneno yako 12 ya uokoaji kufungua pochi ya duka na kubadilisha kati ya Pochi na POS.",
    ownerWordsLabel: "Maneno 12 ya uokoaji",
    unlockWalletBtn: "Fungua pochi",
    unlockingWallet: "Inafungua...",
    showBtn: "Onyesha",
    hideBtn: "Ficha",
    hideWalletStaffBtn: "Ficha pochi kwa wafanyakazi",
    hideWalletNote: "Wafanyakazi wanaweza kupokea malipo kwenda kwenye pochi yako, lakini hawawezi kuifungua wala kutuma sats. Maneno yako 12 pekee ndiyo hufungua tena.",
    confirmHideWallet: "Ficha pochi",
    walletHiddenOk: "Pochi imefichwa. Hali ya wafanyakazi imewashwa.",
    needWordsAndAddr: "Hifadhi maneno 12 na uthibitishe anwani yako ya Lightning kabla ya kuficha pochi.",
    wrongOwnerWords: "Maneno hayo 12 hayalingani na akaunti ya mmiliki wa duka hili.",
    dashboardBtn: "Dashibodi",
    dashboardTitle: "Dashibodi ya Mmiliki",
    dashOverviewTab: "Muhtasari",
    dashTeamTab: "Timu na Majukumu",
    lowAlarmsTitle: "Onyo la akiba ndogo",
    noLowAlarms: "Bidhaa zote zina akiba ya kutosha.",
    salesByEmpTitle: "Mauzo kwa mfanyakazi",
    recentActivityTitle: "Shughuli za hivi karibuni",
    noActivityYet: "Hakuna shughuli bado.",
    branchSetupTitle: "Kiolezo cha sekta na tawi",
    industryLabel: "Sekta ya biashara",
    branchNameLabel: "Jina la tawi",
    saveSetupBtn: "Hifadhi mipangilio",
    setupSavedOk: "Mipangilio imehifadhiwa.",
    addEmpTitle: "Ongeza mfanyakazi",
    empNameLabel: "Jina",
    empPinLabel: "PIN (tarakimu 4 hadi 6)",
    empRoleLabel: "Jukumu",
    empRightsLabel: "Kazi zinazoruhusiwa",
    addEmpBtn: "Ongeza mfanyakazi",
    teamListTitle: "Wafanyakazi",
    soleOwnerNote: "Hali ya mmiliki pekee. Ongeza mfanyakazi wakati wowote kugawa majukumu.",
    customRoleOpt: "Jukumu maalum",
    activeBadge: "Hai",
    pausedBadge: "Imesitishwa",
    pauseEmpBtn: "Sitisha",
    resumeEmpBtn: "Endelea",
    noRights: "Hakuna majukumu",
    staffSwitchBtn: "Mfanyakazi",
    staffPinTitle: "PIN ya Mfanyakazi",
    staffPinSub: "Weka PIN yako ya tarakimu 4 hadi 6 kufungua majukumu yako ya POS.",
    staffPinLabel: "PIN ya Mfanyakazi",
    ownerModeBtn: "Rudi kwa Mmiliki",
    ownerLabel: "Mmiliki",
    badStaffPin: "PIN lazima iwe tarakimu 4 hadi 6.",
    wrongStaffPin: "PIN si sahihi au imesitishwa.",
    needEmpName: "Weka jina la mfanyakazi.",
    needEmpRight: "Chagua angalau jukumu moja.",
    reorderAtLabel: "Onyo la kuagiza kwa",
    reorderQtyLabel: "Kiasi cha kuagiza",
    supplierLabel: "Msambazaji",
    noSupplierOpt: "Hakuna msambazaji",
    basketSegLabel: "Kikapu",
    onlineSegLabel: "Mtandaoni",
    dashRestockTab: "Agiza Akiba",
    poOutTitle: "Maagizo ya akiba yaliyotumwa",
    poInTitle: "Sanduku la msambazaji (maombi mapya)",
    suppliersTitle: "Wasambazaji",
    supNameLabel: "Jina la msambazaji",
    supEmailLabel: "Barua pepe (kwa arifa)",
    supLnLabel: "Anwani ya Ndalashi",
    supAutoLabel: "Arifu msambazaji kiotomatiki akiba ikipungua",
    addSupplierBtn: "Ongeza msambazaji",
    noSuppliersYet: "Ongeza msambazaji mwenye barua pepe au anwani ya Ndalashi ili kuagiza akiba kiotomatiki.",
    noRestockOut: "Hakuna maagizo ya akiba bado.",
    noRestockIn: "Hakuna maombi ya akiba kutoka madukani bado.",
    autoRestockBadge: "Otomatiki",
    manualBadge: "Mkono",
    poRequested: "Imeombwa",
    poInvoiced: "Ankara imetumwa",
    poPaid: "Imelipwa na kuthibitishwa",
    poDelivered: "Imepokelewa",
    poDeclined: "Imekataliwa",
    emailedTag: "Barua pepe imetumwa",
    payInvoiceBtn: "Lipa ankara",
    receiveDeliveryBtn: "Pokea mzigo",
    deliveryAddedOk: "Akiba imeongezwa",
    invoiceTotalPh: "Jumla KSh",
    acceptInvoiceBtn: "Kubali na tuma ankara",
    invoiceSentOk: "Ankara ya Lightning imetumwa",
    needSupplierInfo: "Weka jina la msambazaji na barua pepe au anwani ya Ndalashi.",
    badEmail: "Weka barua pepe sahihi.",
    supplierSavedOk: "Msambazaji amehifadhiwa",
    restockNowBtn: "Agiza",
    restockSentNote: "Ombi la akiba limetumwa",
    dashBranchesTab: "Matawi",
    brandHqTitle: "Makao Makuu ya Chapa na orodha kuu",
    brandNameLabel: "Jina la chapa",
    royaltyPctLabel: "Mrabaha (%)",
    allowPriceOverrideLbl: "Ruhusu matawi kubadilisha bei",
    saveBrandBtn: "Hifadhi chapa",
    syncMasterCatBtn: "Sawazisha orodha kuu",
    masterCatCount: "Bidhaa za orodha kuu",
    brandSavedOk: "Mipangilio ya chapa imehifadhiwa.",
    masterCatSynced: "Orodha kuu imesawazishwa",
    newBranchTitle: "Unda tawi kutoka kiolezo",
    ownershipLabel: "Umiliki",
    companyOwnedOpt: "Tawi la kampuni",
    franchiseeOpt: "Franchisee (funguo zake)",
    createBranchBtn: "Unda tawi",
    branchesListTitle: "Matawi",
    noBranchesYet: "Duka moja tu. Unda tawi jipya wakati wowote ukitumia kiolezo cha sekta.",
    companyBadge: "Kampuni",
    franchiseeBadge: "Franchise",
    todayLabel: "Leo",
    activeBranchTag: "Hai",
    switchBranchBtn: "Tumia tawi",
    branchActiveOk: "Tawi limebadilishwa",
    invoiceRoyaltyBtn: "Tuma ankara ya mrabaha",
    royaltyInvoicedOk: "Ankara ya mrabaha iko tayari",
    royaltiesTitle: "Mirabaha ya franchise",
    payRoyaltyBtn: "Lipa mrabaha",
    transfersTitle: "Uhamisho wa akiba kati ya matawi",
    fromBranchLabel: "Kutoka tawi",
    toBranchLabel: "Kwenda tawi",
    qtyLabel: "Idadi",
    transferBtn: "Hamisha akiba",
    noTransfersYet: "Hakuna uhamisho bado.",
    needBranchName: "Weka jina la tawi.",
    branchCreatedOk: "Tawi limeundwa",
    badTransferBranches: "Chagua matawi mawili tofauti.",
    badTransferItem: "Weka jina la bidhaa na idadi.",
    transferOk: "Uhamisho wa akiba umehifadhiwa",
    tierSupplierBadge: "POS ya Msambazaji",
    tierWholesalerBadge: "POS ya Jumla",
    tierManufacturerBadge: "POS ya Kiwanda",
    moqLabel: "Kiwango cha chini (MOQ)",
    tiersLabel: "Bei ya jumla (idadi:KSh)",
    routeZoneLabel: "Njia / Eneo",
    batchNoLabel: "Nambari ya Kundi",
    rawMaterialLbl: "Malighafi (kiambato cha BOM)",
    rawTag: "Malighafi",
    tierTag: "ngazi",
    bulkTierApplied: "Bei ya jumla",
    belowMoqWarn: "Chini ya MOQ",
    poDispatched: "Imetumwa",
    dispatchPoBtn: "Tuma na punguza",
    dispatchedOk: "Imetumwa",
    cascadeTriggeredNote: "Agizo la juu limetumwa",
    routeSheetTitle: "Orodha ya njia za usafirishaji",
    noRoutesYet: "Maagizo yaliyolipwa yatajipanga hapa kwa njia.",
    unassignedRoute: "Njia haijawekwa",
    unitsWord: "vipande",
    pickListTitle: "Orodha ya ukusanyaji ghalani",
    noPickListYet: "Maagizo ya jumla yaliyolipwa yataonekana hapa.",
    bomTitle: "Orodha ya malighafi kwa kila bidhaa",
    finishedItemLabel: "Bidhaa kamili",
    rawItemLabel: "Malighafi",
    qtyPerUnitLabel: "Idadi kwa moja",
    addBomBtn: "Ongeza malighafi",
    noFinishedItems: "Ongeza bidhaa kamili kwenye Stoki kwanza",
    noRawItems: "Weka alama ya malighafi kwenye Stoki kwanza",
    noBomYet: "Hakuna malighafi iliyounganishwa bado.",
    badBomInput: "Chagua bidhaa, malighafi tofauti, na idadi >= 1.",
    bomSavedOk: "Malighafi imehifadhiwa.",
    runBatchTitle: "Rekodi uzalishaji wa kundi",
    batchQtyLabel: "Idadi iliyozalishwa",
    runBatchBtn: "Rekodi uzalishaji",
    noBatchesYet: "Hakuna uzalishaji uliorekodiwa bado.",
    producedTag: "Imezalishwa",
    badBatchInput: "Chagua bidhaa na idadi ya kundi.",
    rawShortageErr: "Malighafi haitoshi",
    batchRecordedOk: "Uzalishaji umerekodiwa",
    faceSalonBadge: "POS ya Saluni",
    faceGarageBadge: "POS ya Gereji",
    faceRestaurantBadge: "POS ya Mkahawa",
    facePharmacyBadge: "POS ya Dawa",
    faceFieldBadge: "Huduma ya Nje",
    genericLabel: "Kiambato hai / Dawa",
    expiryLabel: "Muda wa kuisha (YYYY-MM)",
    controlledLbl: "Dawa ya maagizo (Rx)",
    durationLabel: "Muda (dakika)",
    rxTag: "Rx",
    expiredTag: "Imeisha",
    expSoonTag: "Inakaribia kuisha",
    pharmaFefoTitle: "Onyo la muda wa dawa (FEFO)",
    noExpiryAlerts: "Hakuna dawa iliyoisha au inayokaribia kuisha.",
    salonClientLabel: "Mteja / Maelezo (si lazima)",
    salonClientPh: "Grace · Kusuka",
    stylistLabel: "Mhudumu / Msusi",
    commPctLabel: "Kamisheni (%)",
    salonCommTitle: "Kamisheni za wahudumu",
    noCommYet: "Huduma zilizolipwa za saluni zitaonekana hapa.",
    commWord: "Kamisheni",
    grossWord: "Jumla",
    vehiclePlateLabel: "Nambari ya gari / Kifaa",
    vehiclePlatePh: "KDA 456B",
    jobNoteLabel: "Maelezo ya kazi (si lazima)",
    jobNotePh: "Breki na kubadilisha mafuta",
    mechanicLabel: "Fundi / Mekanika",
    saveJobCardBtn: "Hifadhi kadi ya kazi",
    garageJobsTitle: "Kadi za kazi gerejini",
    tableQueueLabel: "Meza / Nambari ya foleni",
    tableQueuePh: "Meza 4",
    modifiersLabel: "Maelekezo / Takeaway",
    modifiersPh: "Bila vitunguu, takeaway",
    sendKitchenBtn: "Tuma jikoni",
    kitchenTicketsTitle: "Maagizo ya jikoni",
    fieldJobLabel: "Kazi / Mteja",
    fieldJobPh: "Bomba · Kilimani",
    fieldPinLabel: "Anwani au ramani",
    fieldPinPh: "https://maps.google.com/?q=... au eneo",
    saveFieldJobBtn: "Panga kazi",
    fieldJobsTitle: "Kazi za nje",
    needSvcRef: "Weka nambari ya gari, meza, au kazi kwanza.",
    startRepairBtn: "Anza matengenezo",
    startPrepBtn: "Anza kuandaa",
    markReadyBtn: "Tayari",
    markOnsiteBtn: "Kafika kazini",
    markDoneBtn: "Kamilisha kazi",
    proofNotePh: "Uthibitisho wa kukamilika (si lazima)",
    stQuoted: "Bei imetolewa",
    stRepairing: "Inatengenezwa",
    stPreparing: "Inaandaliwa",
    stOnsite: "Kazini",
    stReady: "Tayari",
    stCompleted: "Imekamilika",
    payTicketBtn: "Lipa",
    noOpenTickets: "Hakuna kazi zilizo wazi sasa.",
    qrPosterBtn: "Chapisha bango la QR (PDF)",
    qrPosterSub: "Changanua kuona bidhaa zetu na kulipa kwa Bitcoin Lightning",
    faceNgoBadge: "Shirika / Mpango",
    projectCodeLabel: "Msimbo wa mradi / ruzuku",
    ngoPurposeLabel: "Kusudi / Eneo (hiari)",
    ngoPurposePh: "Chakula shuleni · Kisumu",
    fieldOfficerLabel: "Afisa wa nyanjani",
    saveDistributionBtn: "Panga usambazaji",
    markDispatchedBtn: "Imetumwa",
    markDistributedBtn: "Imesambazwa",
    ngoDistributionsTitle: "Usambazaji uliopangwa",
    ngoAuditTitle: "Muhtasari wa ukaguzi wa miradi",
    unassignedProject: "Mfuko wa jumla",
    noNgoAuditYet: "Miamala iliyokamilika kwa msimbo wa mradi itaonekana hapa.",
  },
};

const STR = Till.mergeStr(Till.PAY_STR, FACE_STR);
let lang = localStorage.getItem("nd.lang") || "en";
const t = Till.makeT(STR, () => lang);

function loadJson(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "null");
    return v == null ? fallback : v;
  } catch {
    return fallback;
  }
}
function saveJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

let items = StockBook.sanitize(loadJson("nd.items", []));
let basket = loadJson("nd.basket", {});
if (!basket || typeof basket !== "object" || Array.isArray(basket)) basket = {};
let sales = loadJson("nd.sales", []);
if (!Array.isArray(sales)) sales = [];
let shopProfile = loadJson("nd.shop", { name: "", town: "", riderFee: 0, tillId: "", lightningAddress: "", published: false });
if (!shopProfile || typeof shopProfile !== "object") shopProfile = { name: "", town: "", riderFee: 0, tillId: "", lightningAddress: "", published: false };
let orderLocks = loadJson("nd.orderLocks", {});
if (!orderLocks || typeof orderLocks !== "object" || Array.isArray(orderLocks)) orderLocks = {};
let seenPaidOrders = loadJson("nd.seenPaidOrders", []);
if (!Array.isArray(seenPaidOrders)) seenPaidOrders = [];

let catalogSyncTimer = null;
function scheduleCatalogSync() {
  if (!shopProfile.published || !shopProfile.tillId || isStaffMode()) return;
  if (catalogSyncTimer) clearTimeout(catalogSyncTimer);
  catalogSyncTimer = setTimeout(() => {
    catalogSyncTimer = null;
    syncPublishedCatalogSilent();
  }, 600);
}

async function syncPublishedCatalogSilent() {
  if (!shopProfile.published || !shopProfile.tillId || isStaffMode()) return;
  try {
    const sp = await loadSpark();
    if (!sp.hasStoredWallet()) return;
    if (!walletUnlocked) {
      if (sp.hasPinWallet && sp.hasPinWallet()) return;
      await sp.openStoredWallet();
      walletUnlocked = true;
    }
    const shopKey = await getShopAuthKey(sp);
    const sparkAddress = typeof sp.sparkAddress === "function" ? await sp.sparkAddress().catch(() => "") : "";
    const lightningAddress = shopProfile.lightningAddress || await ensureShopLightningAddress(sp, shopProfile.name);
    const catalog = buildPublishCatalog();
    const industry = window.NdalashiTeam ? window.NdalashiTeam.getConfig().industry : "retail";
    const brandName = window.NdalashiBrand ? window.NdalashiBrand.getBrand().brandName : "";
    await postApi("publish", {
      name: shopProfile.name,
      town: shopProfile.town || "",
      industry,
      brandName,
      riderFee: shopProfile.riderFee || 0,
      sparkAddress,
      lightningAddress,
      catalog,
    }, { "X-Ndalashi-Auth": shopKey });
  } catch { /* non-blocking background catalog sync */ }
}

const saveItems = () => { saveJson("nd.items", items); scheduleCatalogSync(); };
const saveBasket = () => saveJson("nd.basket", basket);
const saveSales = () => saveJson("nd.sales", sales);
const saveShop = () => saveJson("nd.shop", shopProfile);
const saveOrderLocks = () => saveJson("nd.orderLocks", orderLocks);
const saveSeenPaid = () => saveJson("nd.seenPaidOrders", seenPaidOrders.slice(0, 300));
const wordsSaved = () => localStorage.getItem("nd.wordsSaved") === "1" || localStorage.getItem("ye-spark-words-saved") === "1";
const staffLnName = () => (localStorage.getItem("nd.staffLnName") || "").trim().toLowerCase();
const isStaffMode = () => localStorage.getItem("nd.staffMode") === "1" && !!staffLnName();

let activeTab = "catalogue";
let activeView = "catalogue"; // catalogue | sell | items | sales | quick | pay | paid | backup | wallet | receipt
let viewingReceiptOrder = null;
let editingItemId = null;
let pendingOrder = null; // { kes, lines, basketSnapshot }
let lastPaid = null; // { kes, sats, lines }
let sellErr = "";
let basketErr = "";
let basketStatus = "";
let lastBadgeCount = 0;
let sparkMod = null;
let walletUnlocked = false;
let cachedShopKey = "";
let payPoll = null;
let payRunId = 0;
let buyerOrders = [];
let buyerOrdersPoll = null;
let buyerOrdersPollMs = 0;

async function loadSpark() {
  if (!sparkMod) sparkMod = await import("/selfcustody/assets/spark-wallet.js");
  return sparkMod;
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function getShopAuthKey(sp) {
  if (cachedShopKey) return cachedShopKey;
  const words = await sp.recoveryWords();
  cachedShopKey = await sha256Hex(`ndalashi-shop-auth:v1:${String(words || "").trim()}`);
  return cachedShopKey;
}

function slugShopName(name) {
  const clean = String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 20);
  return clean.length >= 3 ? clean : "";
}

async function ensureShopLightningAddress(sp, preferredName) {
  if (typeof sp.claimedLnName === "function") {
    const existing = sp.claimedLnName();
    if (existing) {
      const addr = `${existing}@altradits.com`;
      if (shopProfile.lightningAddress !== addr) { shopProfile.lightningAddress = addr; saveShop(); }
      return addr;
    }
  }
  if (shopProfile.lightningAddress && /^[a-z0-9][a-z0-9._-]{2,29}@altradits\.com$/i.test(shopProfile.lightningAddress)) {
    return shopProfile.lightningAddress;
  }
  if (typeof sp.registerLightningAddress !== "function") return "";
  const sparkAddr = typeof sp.sparkAddress === "function" ? await sp.sparkAddress().catch(() => "") : "";
  const suffix = (await sha256Hex(sparkAddr || String(Date.now()))).slice(0, 5);
  const base = slugShopName(preferredName || shopProfile.name);
  const tries = base ? [base, `${base}${suffix.slice(0, 3)}`, `shop${suffix}`] : [`shop${suffix}`, `nd${suffix}`];
  for (const name of tries) {
    try {
      const addr = await sp.registerLightningAddress(name);
      if (addr) {
        shopProfile.lightningAddress = addr;
        saveShop();
        return addr;
      }
    } catch (e) {
      if (!/taken/i.test(String(e && e.message))) break;
    }
  }
  return "";
}

async function apiFetch(path, opts = {}) {
  const headers = { Accept: "application/json", ...(opts.headers || {}) };
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  let r;
  try {
    r = await fetch("/api/ndalashi/" + path, {
      method: opts.method || "GET",
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new Error(t("noConn"));
  }
  const d = await r.json().catch(() => null);
  if (!r.ok || !d || d.success === false) {
    const msg = r.status === 501 ? t("checkoutOff") : (d && typeof d.error === "string" ? d.error : t("tryAgain"));
    throw Object.assign(new Error(msg), { status: r.status });
  }
  return d;
}

async function postApi(path, body, extraHeaders) {
  return apiFetch(path, { method: "POST", body: body || {}, headers: extraHeaders });
}

function stopPoll() {
  payRunId++;
  if (payPoll) clearInterval(payPoll);
  payPoll = null;
}

const ALL_PANES = ["pane-catalogue", "pane-sell", "pane-items", "pane-sales", "view-quick", "view-pay", "view-paid", "view-backup", "view-owner-unlock", "view-staff-pin", "view-dashboard", "view-wallet", "view-receipt"];
const TAB_IDS = { catalogue: "pane-catalogue", sell: "pane-sell", items: "pane-items", sales: "pane-sales" };
let ordersSeg = "basket"; // basket | online (used only when both exist)

function canDo(rightId) {
  return window.NdalashiTeam ? window.NdalashiTeam.hasRight(rightId) : true;
}

function firstAllowedTab() {
  if (canDo("sell")) return "catalogue";
  if (canDo("orders_fulfil")) return "sell";
  if (canDo("stock_edit") || canDo("restock_request") || canDo("shop_publish")) return "items";
  if (canDo("sales_view")) return "sales";
  return "catalogue";
}

function syncRoleUi() {
  const staff = isStaffMode();
  const emp = window.NdalashiTeam ? window.NdalashiTeam.getActiveStaff() : null;
  const hasEmps = window.NdalashiTeam ? window.NdalashiTeam.hasRoster() : false;
  const isOwnerSession = !staff && !emp;
  const ownerReady = isOwnerSession && wordsSaved();
  $("btn-top-wallet").hidden = !ownerReady;
  $("btn-owner-dash").hidden = !isOwnerSession;
  $("btn-sales-wallet").hidden = !isOwnerSession;
  $("btn-open-recovery").hidden = !isOwnerSession;
  $("btn-owner-unlock").hidden = isOwnerSession;

  const swBtn = $("btn-staff-switch");
  swBtn.hidden = !hasEmps;
  if (hasEmps) {
    swBtn.textContent = emp ? emp.name : t("ownerLabel");
  }

  // Enforce least-privilege role visibility on POS tabs & controls
  const showCat = canDo("sell");
  const showOrders = canDo("sell") || canDo("orders_fulfil");
  const showStock = canDo("stock_edit") || canDo("restock_request") || canDo("shop_publish");
  const showSales = canDo("sales_view");
  $("nav-catalogue").hidden = !showCat;
  $("nav-sell").hidden = !showOrders;
  $("nav-items").hidden = !showStock;
  $("nav-sales").hidden = !showSales;
  $("btn-cat-amount").hidden = !canDo("sell");
  $("btn-empty-amount").hidden = !canDo("sell");
  $("btn-empty-add").hidden = !canDo("stock_edit");
  $("btn-toggle-add").hidden = !canDo("stock_edit");
  $("pub-bar").hidden = !canDo("shop_publish");
  if (!isOwnerSession) {
    $("btn-clear-data").hidden = true;
    $("clear-data-box").hidden = true;
  }
  if (staff || emp) {
    $("backup-reminder").hidden = true;
    $("stock-words-nudge").hidden = true;
    $("paid-backup-hint").hidden = true;
  }
  if (window.NdalashiSupply) window.NdalashiSupply.syncIndustryUi();
  if (window.NdalashiService) window.NdalashiService.syncIndustryUi();
}

function showView(name) {
  if (name !== "catalogue") stopScan();
  if (name !== "pay") stopPoll();
  activeView = name;
  const targetId = TAB_IDS[name] || `view-${name}`;
  for (const id of ALL_PANES) $(id).hidden = id !== targetId;
  const isTab = name in TAB_IDS;
  if (isTab) activeTab = name;
  $("pos-nav").hidden = !isTab;
  document.querySelectorAll("[data-nav]").forEach((btn) => {
    const on = btn.getAttribute("data-nav") === activeTab;
    btn.classList.toggle("active", on);
    if (on) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });
  if (name === "catalogue") renderCatalogue();
  if (name === "items") { renderPublishBar(); renderItems(); }
  if (name === "sell") { renderBasketCheckout(); if (shopProfile.published && shopProfile.tillId) syncBuyerOrders(); }
  if (name === "sales") renderSales();
}

function posQty(id) {
  return Math.max(0, Math.floor(Number(basket[id]) || 0));
}

function basketCount() {
  const { lines } = StockBook.basketTotal(items, basket);
  return lines.reduce((sum, l) => sum + l.qty, 0);
}

const PAID_ORDER_STATES = new Set(["paid", "ready", "out", "done"]);

function pendingBuyerOrderCount() {
  return buyerOrders.filter((o) => o && o.status === "paid").length;
}

function updateSellBadge(animate) {
  const count = basketCount() + pendingBuyerOrderCount();
  const badge = $("sell-badge");
  badge.hidden = count <= 0;
  badge.textContent = count > 99 ? "99+" : String(count);
  if (animate && count > 0 && count !== lastBadgeCount) {
    badge.classList.remove("pop");
    void badge.offsetWidth;
    badge.classList.add("pop");
  }
  lastBadgeCount = count;
}

function addToBasket(id) {
  const it = items.find((x) => x.id === id);
  if (!it) return;
  const cur = posQty(id);
  const moq = typeof StockBook.minOrderQty === "function" ? StockBook.minOrderQty(it) : 1;
  const nextQty = cur === 0 ? moq : cur + 1;
  if (nextQty > it.stock) {
    sellErr = t("basketStockErr");
    basketErr = t("basketStockErr");
    renderCatalogue();
    renderItems();
    if (activeView === "sell") renderBasketCheckout();
    return;
  }
  sellErr = "";
  basketErr = "";
  basket[id] = nextQty;
  saveBasket();
  updateSellBadge(true);
  renderCatalogue();
  renderItems();
  if (activeView === "sell") renderBasketCheckout();
}

function stepBasket(id, action) {
  sellErr = "";
  basketErr = "";
  const q = posQty(id);
  const it = items.find((x) => x.id === id);
  const moq = it && typeof StockBook.minOrderQty === "function" ? StockBook.minOrderQty(it) : 1;
  if (action === "inc") { addToBasket(id); return; }
  if (action === "dec") {
    if (q - 1 < moq) delete basket[id];
    else basket[id] = q - 1;
  } else if (action === "del") {
    delete basket[id];
  } else {
    return;
  }
  saveBasket();
  updateSellBadge(false);
  renderCatalogue();
  renderItems();
  renderBasketCheckout();
}

function clearBasket() {
  sellErr = "";
  basketErr = "";
  basket = {};
  saveBasket();
  updateSellBadge(false);
  renderCatalogue();
  renderItems();
  renderBasketCheckout();
}

function makePickRow(it) {
  const qty = posQty(it.id);
  const row = document.createElement("button");
  row.type = "button";
  row.className = "pos-row";
  row.dataset.posAdd = it.id;

  const main = document.createElement("span");
  main.className = "pos-row-main";
  const name = document.createElement("span");
  name.className = "pos-row-name";
  name.textContent = it.name;
  const meta = document.createElement("span");
  const state = StockBook.lowState(it);
  const expSt = StockBook.expiryState ? StockBook.expiryState(it) : "none";
  meta.className = (state === "out" || expSt === "expired")
    ? "pos-row-meta out"
    : (state === "low" || expSt === "soon")
      ? "pos-row-meta warn"
      : "pos-row-meta";
  const metaParts = [state === "out"
    ? t("outStock")
    : state === "low"
      ? `${t("stock")} ${it.stock} · ${t("lowStock")}`
      : `${t("stock")} ${it.stock}`];
  if (it.generic) metaParts.push(it.generic);
  if (it.expiry) metaParts.push(expSt === "expired" ? `${t("expiredTag")} ${it.expiry}` : `Exp ${it.expiry}`);
  if (it.controlled) metaParts.push(t("rxTag"));
  if (it.durationMin) metaParts.push(`${it.durationMin}m`);
  if (it.projectCode) metaParts.push(it.projectCode);
  if (it.moq && it.moq >= 2) metaParts.push(`MOQ ${it.moq}`);
  if (Array.isArray(it.tiers) && it.tiers.length) metaParts.push(`${it.tiers[0].minQty}+: ${kesFmt(it.tiers[0].price)}`);
  if (it.batchNo) metaParts.push(it.batchNo);
  if (it.isRaw) metaParts.push(t("rawTag"));
  meta.textContent = metaParts.join(" · ");
  main.append(name, meta);

  const right = document.createElement("span");
  right.className = "pos-row-right";
  const price = document.createElement("span");
  price.className = "pos-price";
  price.textContent = kesFmt(it.price);
  right.append(price);
  if (qty > 0) {
    const badge = document.createElement("span");
    badge.className = "pos-qty";
    badge.textContent = `x${qty}`;
    right.append(badge);
  }
  row.append(main, right);
  return { row, qty };
}

function makeShareSvg() {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const c1 = document.createElementNS(ns, "circle"); c1.setAttribute("cx", "18"); c1.setAttribute("cy", "5"); c1.setAttribute("r", "3");
  const c2 = document.createElementNS(ns, "circle"); c2.setAttribute("cx", "6"); c2.setAttribute("cy", "12"); c2.setAttribute("r", "3");
  const c3 = document.createElementNS(ns, "circle"); c3.setAttribute("cx", "18"); c3.setAttribute("cy", "19"); c3.setAttribute("r", "3");
  const l1 = document.createElementNS(ns, "line"); l1.setAttribute("x1", "8.59"); l1.setAttribute("y1", "13.51"); l1.setAttribute("x2", "15.42"); l1.setAttribute("y2", "17.49");
  const l2 = document.createElementNS(ns, "line"); l2.setAttribute("x1", "15.41"); l2.setAttribute("y1", "6.51"); l2.setAttribute("x2", "8.59"); l2.setAttribute("y2", "10.49");
  svg.append(c1, c2, c3, l1, l2);
  return svg;
}

function catalogueSharePayload() {
  if (!shopProfile.published || !shopProfile.tillId) return null;
  const url = `${location.origin}/ndalashi/shops?id=${encodeURIComponent(shopProfile.tillId)}`;
  const head = [shopProfile.name, shopProfile.town].filter(Boolean).join(" · ");
  const text = `${head}\n${t("shareCatalogueText")}`;
  return { title: shopProfile.name || "POS", text, url, full: `${text}\n${url}` };
}

function itemSharePayload(it) {
  if (!shopProfile.published || !shopProfile.tillId || !it) return null;
  const url = `${location.origin}/ndalashi/shops?id=${encodeURIComponent(shopProfile.tillId)}&item=${encodeURIComponent(it.name)}`;
  const title = `${it.name} · ${kesFmt(it.price)}`;
  const text = `${title}\n${shopProfile.name || ""}\n${t("shareItemText")}`.trim();
  return { title, text, url, full: `${text}\n${url}` };
}

async function runShare(payload, feedbackEl) {
  if (!payload) return;
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ title: payload.title, text: payload.text, url: payload.url });
      return;
    } catch (e) {
      if (e && e.name === "AbortError") return;
    }
  }
  await Till.copyText(payload.full);
  if (feedbackEl) {
    feedbackEl.textContent = t("shareCopied");
    feedbackEl.hidden = false;
  }
}

function renderCatalogue() {
  const hasItems = items.length > 0;
  const live = Boolean(shopProfile.published && shopProfile.tillId);
  $("btn-cat-share").hidden = !live;
  $("cat-empty").hidden = hasItems;
  $("cat-search-row").hidden = !hasItems;
  $("cat-list").hidden = !hasItems;
  const errEl = $("cat-err");
  errEl.textContent = sellErr;
  errEl.hidden = !sellErr;
  if (!hasItems) return;

  const list = $("cat-list");
  list.replaceChildren();
  const q = ($("cat-search").value || "").trim().toLowerCase();
  const hits = items.filter((it) => (StockBook.matchesSearch ? StockBook.matchesSearch(it, q) : (!q || it.name.toLowerCase().includes(q) || (it.code && it.code.toLowerCase().includes(q)))));
  if (!hits.length) {
    const p = document.createElement("p");
    p.className = "nd-sub";
    p.textContent = t("noMatch");
    list.append(p);
    return;
  }
  for (const it of hits) {
    const { row, qty } = makePickRow(it);
    const wrap = document.createElement("div");
    wrap.className = qty > 0 ? "pos-row-wrap has-qty" : "pos-row-wrap";
    wrap.append(row);
    if (live) {
      const shareBtn = document.createElement("button");
      shareBtn.type = "button";
      shareBtn.className = "pos-share-btn";
      shareBtn.dataset.posShare = it.id;
      shareBtn.setAttribute("aria-label", `${t("shareBtn")} ${it.name}`);
      shareBtn.append(makeShareSvg());
      shareBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        runShare(itemSharePayload(it), $("cat-ok"));
      });
      wrap.append(shareBtn);
    }
    list.append(wrap);
  }
}

function closeStockDrawers(keep) {
  if (keep !== "add") {
    $("add-item-box").hidden = true;
    $("btn-toggle-add").textContent = t("newItem");
  }
  if (keep !== "pub") {
    $("pub-form").hidden = true;
    renderPublishBar();
  }
  if (keep !== "clear") {
    armedClearScope = "";
    $("clear-data-box").hidden = true;
  }
}

function setAddFormOpen(open) {
  if (open) closeStockDrawers("add");
  $("add-item-box").hidden = !open;
  $("btn-toggle-add").textContent = open ? t("closeForm") : t("newItem");
  renderItems();
}

function makePencilSvg() {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const p1 = document.createElementNS(ns, "path");
  p1.setAttribute("d", "M12 20h9");
  const p2 = document.createElementNS(ns, "path");
  p2.setAttribute("d", "M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z");
  svg.append(p1, p2);
  return svg;
}

function renderItems() {
  const hasItems = items.length > 0;
  if (!hasItems) {
    $("add-item-box").hidden = false;
    $("btn-toggle-add").textContent = t("closeForm");
  }
  if (editingItemId && !items.some((x) => x.id === editingItemId)) editingItemId = null;
  $("shelf-value").hidden = !hasItems;
  $("shelf-value").textContent = `${t("shelfValue")}: ${kesFmt(StockBook.stockValue(items))}`;
  $("sell-search-row").hidden = !hasItems;
  $("pos-list").hidden = !hasItems;
  renderClearDataPanel();
  const errEl = $("sell-err");
  errEl.textContent = sellErr;
  errEl.hidden = !sellErr;

  if (!hasItems) return;

  const list = $("pos-list");
  list.replaceChildren();
  const q = ($("pos-search").value || "").trim().toLowerCase();
  const hits = items.filter((it) => (StockBook.matchesSearch ? StockBook.matchesSearch(it, q) : (!q || it.name.toLowerCase().includes(q) || (it.code && it.code.toLowerCase().includes(q)))));
  if (!hits.length) {
    const p = document.createElement("p");
    p.className = "nd-sub";
    p.textContent = t("noMatch");
    list.append(p);
    return;
  }

  for (const it of hits) {
    if (editingItemId === it.id) {
      const card = document.createElement("div");
      card.className = "edit-card";
      card.dataset.editCard = it.id;

      const head = document.createElement("div");
      head.className = "edit-card-head";
      const title = document.createElement("span");
      title.className = "edit-card-name";
      title.textContent = it.name;
      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "nd-link";
      cancelBtn.textContent = t("cancel");
      cancelBtn.addEventListener("click", () => { editingItemId = null; renderItems(); });
      head.append(title, cancelBtn);

      const duo = document.createElement("div");
      duo.className = "form-duo";

      const priceWrap = document.createElement("div");
      const priceLbl = document.createElement("label");
      priceLbl.textContent = t("price");
      const priceIn = document.createElement("input");
      priceIn.value = String(it.price);
      priceIn.setAttribute("inputmode", "numeric");
      priceIn.setAttribute("autocomplete", "off");
      priceIn.setAttribute("aria-label", `${it.name} ${t("price")}`);
      priceIn.dataset.editPrice = it.id;
      if (window.NdalashiBrand && window.NdalashiBrand.isPriceLocked()) priceIn.disabled = true;
      priceWrap.append(priceLbl, priceIn);

      const stockWrap = document.createElement("div");
      const stockLbl = document.createElement("label");
      stockLbl.textContent = t("stock");
      const stockIn = document.createElement("input");
      stockIn.value = String(it.stock);
      stockIn.setAttribute("inputmode", "numeric");
      stockIn.setAttribute("autocomplete", "off");
      stockIn.setAttribute("aria-label", `${it.name} ${t("stock")}`);
      stockIn.dataset.editStock = it.id;
      stockWrap.append(stockLbl, stockIn);

      duo.append(priceWrap, stockWrap);

      const reorderWrap = document.createElement("div");
      const reorderLbl = document.createElement("label");
      reorderLbl.textContent = t("reorderAtLabel");
      const reorderIn = document.createElement("input");
      reorderIn.value = String(StockBook.reorderLimit ? StockBook.reorderLimit(it) : 2);
      reorderIn.setAttribute("inputmode", "numeric");
      reorderIn.setAttribute("autocomplete", "off");
      reorderIn.setAttribute("aria-label", `${it.name} ${t("reorderAtLabel")}`);
      reorderIn.dataset.editReorder = it.id;
      reorderWrap.append(reorderLbl, reorderIn);

      let b2bEditDuo = null;
      let moqIn = null;
      let tiersIn = null;
      if (window.NdalashiSupply && window.NdalashiSupply.isSupplyTier()) {
        b2bEditDuo = document.createElement("div");
        b2bEditDuo.className = "form-duo";
        const mWrap = document.createElement("div");
        const mLbl = document.createElement("label");
        mLbl.textContent = t("moqLabel");
        moqIn = document.createElement("input");
        moqIn.value = it.moq ? String(it.moq) : "";
        moqIn.placeholder = "1";
        moqIn.setAttribute("inputmode", "numeric");
        moqIn.setAttribute("autocomplete", "off");
        moqIn.dataset.editMoq = it.id;
        mWrap.append(mLbl, moqIn);

        const tWrap = document.createElement("div");
        const tLbl = document.createElement("label");
        tLbl.textContent = t("tiersLabel");
        tiersIn = document.createElement("input");
        tiersIn.value = StockBook.formatTiers ? StockBook.formatTiers(it.tiers) : "";
        tiersIn.placeholder = "10:900, 50:820";
        tiersIn.setAttribute("autocomplete", "off");
        tiersIn.dataset.editTiers = it.id;
        tWrap.append(tLbl, tiersIn);
        b2bEditDuo.append(mWrap, tWrap);
      }

      const actions = document.createElement("div");
      actions.className = "edit-card-actions";
      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "nd-btn";
      saveBtn.dataset.editSave = it.id;
      saveBtn.textContent = t("saveShort");
      saveBtn.addEventListener("click", () => {
        const nextPrice = Math.max(0, Math.round(Number(String(priceIn.value).replace(/[^0-9.]/g, "")) || 0));
        const nextStock = Math.max(0, Math.floor(Number(String(stockIn.value).replace(/[^0-9]/g, "")) || 0));
        const nextReorder = Math.max(0, Math.floor(Number(String(reorderIn.value).replace(/[^0-9]/g, "")) || 0));
        items = StockBook.setPrice(items, it.id, nextPrice);
        const delta = nextStock - it.stock;
        if (delta !== 0) items = StockBook.adjustStock(items, it.id, delta);
        if (typeof StockBook.setReorder === "function") items = StockBook.setReorder(items, it.id, nextReorder);
        if (moqIn && tiersIn) {
          const nextMoq = Math.floor(Number(String(moqIn.value || "").replace(/[^0-9]/g, "")) || 0);
          const nextTiers = StockBook.parseTiers ? StockBook.parseTiers(tiersIn.value) : [];
          items = StockBook.sanitize(items.map((x) => {
            if (x.id !== it.id) return x;
            const u = { ...x };
            if (nextMoq >= 2) u.moq = nextMoq; else delete u.moq;
            if (nextTiers.length) u.tiers = nextTiers; else delete u.tiers;
            return u;
          }));
        }
        if (posQty(it.id) > nextStock) {
          if (nextStock <= 0) delete basket[it.id];
          else basket[it.id] = nextStock;
          saveBasket();
          updateSellBadge(false);
        }
        saveItems();
        if (window.NdalashiTeam) {
          const updated = items.find((x) => x.id === it.id);
          window.NdalashiTeam.reportEvent({
            kind: updated && StockBook.lowState(updated) !== "ok" ? "low_stock" : "stock",
            itemName: it.name,
            stock: nextStock,
            reorderAt: nextReorder,
            note: `${t("stock")} ${nextStock} · ${kesFmt(nextPrice)}`,
          });
          if (updated && StockBook.lowState(updated) !== "ok" && window.NdalashiRestock) {
            window.NdalashiRestock.checkAutoRestock(updated);
          }
        }
        editingItemId = null;
        renderCatalogue();
        renderItems();
        renderBasketCheckout();
      });
      const rmBtn = document.createElement("button");
      rmBtn.type = "button";
      rmBtn.className = "nd-btn ghost rm";
      rmBtn.dataset.editRemove = it.id;
      rmBtn.textContent = t("removeItem");
      rmBtn.addEventListener("click", () => {
        items = StockBook.removeItem(items, it.id);
        delete basket[it.id];
        editingItemId = null;
        saveItems(); saveBasket(); updateSellBadge(false); renderCatalogue(); renderItems(); renderBasketCheckout();
      });
      actions.append(saveBtn, rmBtn);

      if (b2bEditDuo) card.append(head, duo, reorderWrap, b2bEditDuo, actions);
      else card.append(head, duo, reorderWrap, actions);
      list.append(card);
      continue;
    }

    const { row, qty } = makePickRow(it);
    const wrap = document.createElement("div");
    wrap.className = qty > 0 ? "pos-row-wrap has-qty" : "pos-row-wrap";

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "pos-edit-btn";
    editBtn.dataset.posEdit = it.id;
    editBtn.setAttribute("aria-label", `${t("edit")} ${it.name}`);
    editBtn.append(makePencilSvg());
    editBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      editingItemId = it.id;
      renderItems();
    });

    wrap.append(row, editBtn);
    list.append(wrap);
  }
}

function renderBasketCheckout() {
  const { lines, total } = StockBook.basketTotal(items, basket);
  const count = lines.reduce((sum, l) => sum + l.qty, 0);
  const hasLines = lines.length > 0;
  const hasBuyerOrders = buyerOrders.length > 0;
  const hasSvcTickets = window.NdalashiService ? window.NdalashiService.hasOpenTickets() : false;
  const hasAny = hasLines || hasBuyerOrders || hasSvcTickets;

  const hasBoth = hasLines && hasBuyerOrders;
  $("orders-seg").hidden = !hasBoth;
  if (hasBoth) {
    $("btn-orders-seg-basket").textContent = `${t("basketSegLabel")} (${count})`;
    $("btn-orders-seg-online").textContent = `${t("onlineSegLabel")} (${buyerOrders.length})`;
    $("btn-orders-seg-basket").classList.toggle("ghost", ordersSeg !== "basket");
    $("btn-orders-seg-online").classList.toggle("ghost", ordersSeg !== "online");
  } else {
    ordersSeg = hasLines ? "basket" : "online";
  }

  const showBasketSection = hasLines && (!hasBoth || ordersSeg === "basket");
  $("btn-clear-basket").hidden = !showBasketSection;
  $("btn-orders-sync").hidden = !(shopProfile.published && shopProfile.tillId);
  $("btn-quick-open").hidden = showBasketSection || !canDo("sell");
  $("basket-empty").hidden = hasAny;
  $("orders-scroll").hidden = !hasAny;
  $("pos-basket-lines").hidden = !showBasketSection;
  $("checkout-total").hidden = !showBasketSection;
  $("btn-pay-now").hidden = !showBasketSection;

  const bErr = $("basket-err");
  bErr.textContent = basketErr;
  bErr.hidden = !basketErr;
  const bStat = $("basket-status");
  bStat.textContent = basketStatus;
  bStat.hidden = !basketStatus;

  const list = $("pos-basket-lines");
  list.replaceChildren();
  for (const l of lines) {
    const card = document.createElement("div");
    card.className = "basket-card";

    const main = document.createElement("div");
    main.className = "basket-card-main";
    const name = document.createElement("span");
    name.className = "basket-card-name";
    name.textContent = l.name;
    const sub = document.createElement("span");
    sub.className = "basket-card-sub";
    const baseIt = items.find((x) => x.id === l.id);
    const tierNote = baseIt && l.price < baseIt.price ? ` · ${t("bulkTierApplied")}` : "";
    sub.textContent = `${l.qty} x ${kesFmt(l.price)} ${t("eachWord")}${tierNote}`;
    main.append(name, sub);

    const ctrl = document.createElement("div");
    ctrl.className = "basket-card-ctrl";
    const amt = document.createElement("span");
    amt.className = "basket-card-amt";
    amt.textContent = kesFmt(l.price * l.qty);
    const dec = document.createElement("button");
    dec.type = "button"; dec.className = "step-btn"; dec.textContent = "-";
    dec.setAttribute("aria-label", `- ${l.name}`);
    dec.addEventListener("click", () => stepBasket(l.id, "dec"));
    const inc = document.createElement("button");
    inc.type = "button"; inc.className = "step-btn"; inc.textContent = "+";
    inc.setAttribute("aria-label", `+ ${l.name}`);
    inc.addEventListener("click", () => stepBasket(l.id, "inc"));
    const del = document.createElement("button");
    del.type = "button"; del.className = "step-btn"; del.textContent = "x";
    del.setAttribute("aria-label", `${t("removeItem")} ${l.name}`);
    del.addEventListener("click", () => stepBasket(l.id, "del"));
    ctrl.append(amt, dec, inc, del);

    card.append(main, ctrl);
    list.append(card);
  }

  $("checkout-total-label").textContent = `${t("totalLabel")} · ${count} ${count === 1 ? t("itemWord") : t("itemsWord")}`;
  $("checkout-total-val").textContent = kesFmt(total);
  $("pay-bar-text").textContent = `${t("pay")} · ${kesFmt(total)}`;
  $("pay-bar-count").textContent = `${count} ${count === 1 ? t("itemWord") : t("itemsWord")}`;
  if (window.NdalashiService) {
    window.NdalashiService.renderBasketControls();
    window.NdalashiService.renderTicketsList();
  }
  renderBuyerOrders();
}

function renderPublishBar() {
  const live = Boolean(shopProfile.published && shopProfile.tillId);
  $("pub-dot").classList.toggle("live", live);
  $("pub-status-text").textContent = live
    ? `${t("shopOnline")} · ${shopProfile.name || "POS"}`
    : t("shopOffline");
  $("btn-pub-share").hidden = !live;
  $("btn-cat-share").hidden = !live;
  $("btn-pub-toggle").textContent = $("pub-form").hidden
    ? (live ? t("manageBtn") : t("publishBtn"))
    : t("closeForm");
  $("btn-pub-off").hidden = !live;
  const waBtn = $("btn-pub-wa");
  const payload = catalogueSharePayload();
  waBtn.hidden = !payload;
  if (payload) waBtn.href = `https://wa.me/?text=${encodeURIComponent(payload.full)}`;
  $("btn-pub-poster").hidden = !live;
  $("stock-words-nudge").hidden = !(live && !wordsSaved() && !isStaffMode());
  syncRoleUi();
  renderClearDataPanel();
}

let armedClearScope = "";

function hasShopProfileData() {
  return Boolean(shopProfile.name || shopProfile.town || shopProfile.riderFee || shopProfile.published);
}

function renderClearDataPanel() {
  const hasBasket = basketCount() > 0;
  const hasStock = items.length > 0;
  const hasShop = hasShopProfileData();
  const hasAny = hasBasket || hasStock || hasShop;
  $("btn-clear-data").hidden = !hasAny;
  if (!hasAny) $("clear-data-box").hidden = true;

  const opts = [
    ["btn-clear-basket-data", "basket", hasBasket, "clearBasketOpt"],
    ["btn-clear-stock-data", "stock", hasStock, "clearStockOpt"],
    ["btn-clear-shop-data", "shop", hasShop, "clearShopOpt"],
    ["btn-clear-all-data", "all", hasAny, "clearAllOpt"],
  ];
  for (const [id, scope, show, key] of opts) {
    const btn = $(id);
    btn.hidden = !show;
    btn.textContent = armedClearScope === scope ? t("tapAgainConfirm") : t(key);
  }
}

// Shops may freely clear non-transaction data (active basket, stock items,
// shop profile and directory listing). Paid sales (nd.sales), paid buyer
// order records (nd.seenPaidOrders), and Spark wallet keys/transactions are
// strictly immutable and are never cleared here.
async function clearShopData(scope) {
  $("clear-err").hidden = true;
  $("clear-ok").hidden = true;
  if (armedClearScope !== scope) {
    armedClearScope = scope;
    renderClearDataPanel();
    return;
  }
  armedClearScope = "";
  try {
    if ((scope === "shop" || scope === "all") && shopProfile.published && shopProfile.tillId) {
      const sp = await ensureWalletReady({ box: "pub-pin-box", inp: "pub-pin", go: "pub-pin-go" }, $("clear-err"));
      if (!sp) return;
      const shopKey = await getShopAuthKey(sp);
      await postApi("unpublish", { tillId: shopProfile.tillId }, { "X-Ndalashi-Auth": shopKey });
      stopBuyerOrdersPoll();
    }
    if (scope === "basket" || scope === "stock" || scope === "all") {
      basket = {};
      saveBasket();
    }
    if (scope === "stock" || scope === "all") {
      items = [];
      editingItemId = null;
      saveItems();
    }
    if (scope === "shop" || scope === "all") {
      shopProfile = { name: "", town: "", riderFee: 0, tillId: "", lightningAddress: "", published: false };
      saveShop();
      $("pub-name").value = "";
      $("pub-town").value = "";
      $("pub-rider").value = "";
      $("pub-form").hidden = true;
    }
    if (scope === "all") {
      orderLocks = {};
      saveOrderLocks();
    }
    $("clear-ok").textContent = t("clearedOk");
    $("clear-ok").hidden = false;
    updateSellBadge(false);
    renderCatalogue();
    renderItems();
    renderBasketCheckout();
    renderPublishBar();
    renderSales();
  } catch (e) {
    $("clear-err").textContent = e && e.message ? e.message : t("tryAgain");
    $("clear-err").hidden = false;
    renderClearDataPanel();
  }
}

function buildPublishCatalog() {
  return items
    .filter((it) => !it.isRaw)
    .map((it) => {
      const lim = StockBook.reorderLimit ? StockBook.reorderLimit(it) : 2;
      const out = {
        name: it.name,
        price: it.price,
        avail: it.stock > lim ? "in" : it.stock > 0 ? "low" : "out",
      };
      if (it.moq >= 2) out.moq = it.moq;
      if (Array.isArray(it.tiers) && it.tiers.length) out.tiers = it.tiers;
      if (it.generic) out.generic = it.generic;
      if (it.controlled) out.controlled = true;
      if (it.durationMin >= 1) out.durationMin = it.durationMin;
      return out;
    });
}

function printCounterQrPoster() {
  if (!shopProfile.published || !shopProfile.tillId) return;
  const host = $("sales-print");
  const box = document.createElement("div");
  box.style.cssText = "max-width:520px;margin:18px auto;padding:28px 24px;border:2px solid #2a2035;border-radius:18px;text-align:center;font-family:Figtree,system-ui,sans-serif;color:#111";

  const logo = document.createElement("img");
  logo.src = "/assets/logo.png";
  logo.alt = "Altradits";
  logo.style.cssText = "height:34px;width:auto;margin-bottom:14px";

  const h1 = document.createElement("h1");
  h1.textContent = shopProfile.name || "Ndalashi POS";
  h1.style.cssText = "margin:0 0 6px;font-size:28px;line-height:1.15";

  const cfg = window.NdalashiTeam ? window.NdalashiTeam.getConfig() : {};
  const tpl = window.NdalashiTemplates ? window.NdalashiTemplates.templateById(cfg.industry) : null;
  const subParts = [tpl ? (lang === "sw" ? tpl.sw : tpl.en) : "", shopProfile.town].filter(Boolean);
  const meta = document.createElement("p");
  meta.textContent = subParts.join(" · ");
  meta.style.cssText = "margin:0 0 18px;font-size:15px;color:#555";

  const shopUrl = `${location.origin}/ndalashi/shops?id=${encodeURIComponent(shopProfile.tillId)}`;
  const qrWrap = document.createElement("div");
  qrWrap.style.cssText = "width:260px;height:260px;margin:0 auto 16px;padding:12px;border:4px solid #F7931A;border-radius:18px;background:#fff";
  renderQrInto(qrWrap, shopUrl);

  const cta = document.createElement("p");
  cta.textContent = t("qrPosterSub");
  cta.style.cssText = "margin:0 0 8px;font-size:17px;font-weight:700";

  const lnP = document.createElement("p");
  lnP.textContent = shopProfile.lightningAddress ? `⚡ ${shopProfile.lightningAddress}` : shopUrl;
  lnP.style.cssText = "margin:0;font-size:14px;color:#444;word-break:break-all";

  box.append(logo, h1, meta, qrWrap, cta, lnP);
  host.replaceChildren(box);
  window.print();
}

async function publishShopCatalogue() {
  $("pub-err").hidden = true;
  $("pub-ok").hidden = true;
  const name = $("pub-name").value.trim();
  const town = $("pub-town").value.trim();
  const riderFee = Math.max(0, Math.round(Number(String($("pub-rider").value || "").replace(/[^0-9.]/g, "")) || 0));
  if (!name) {
    $("pub-err").textContent = t("needShopName");
    $("pub-err").hidden = false;
    return;
  }
  const catalog = buildPublishCatalog();
  if (!catalog.length) {
    $("pub-err").textContent = t("needStockToPublish");
    $("pub-err").hidden = false;
    return;
  }
  const btn = $("btn-pub-save");
  btn.disabled = true;
  btn.textContent = t("publishing");
  try {
    const sp = await ensureWalletReady({ box: "pub-pin-box", inp: "pub-pin", go: "pub-pin-go" }, $("pub-err"));
    if (!sp) return;
    const shopKey = await getShopAuthKey(sp);
    const sparkAddress = typeof sp.sparkAddress === "function" ? await sp.sparkAddress() : "";
    const lightningAddress = await ensureShopLightningAddress(sp, name);
    const industry = window.NdalashiTeam ? window.NdalashiTeam.getConfig().industry : "retail";
    const brandName = window.NdalashiBrand ? window.NdalashiBrand.getBrand().brandName : "";
    const res = await postApi("publish", {
      name, town, industry, brandName, riderFee, sparkAddress, lightningAddress, catalog,
    }, { "X-Ndalashi-Auth": shopKey });
    shopProfile = {
      name: res.shop.name,
      town: res.shop.town || "",
      riderFee: res.shop.riderFee || 0,
      tillId: res.shop.tillId,
      lightningAddress: res.shop.lightningAddress || lightningAddress || "",
      published: true,
    };
    saveShop();
    $("pub-ok").textContent = t("publishedOk");
    $("pub-ok").hidden = false;
    renderPublishBar();
    renderBasketCheckout();
    startBuyerOrdersPoll();
    syncBuyerOrders();
    if (!wordsSaved()) {
      await openRecoveryBackup(`${res.shop.name}: ${t("shopLiveWordsNote")}`);
    }
  } catch (e) {
    $("pub-err").textContent = e && e.message ? e.message : t("tryAgain");
    $("pub-err").hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = t("publishCatalogue");
  }
}

async function unpublishShopCatalogue() {
  $("pub-err").hidden = true;
  $("pub-ok").hidden = true;
  try {
    const sp = await ensureWalletReady({ box: "pub-pin-box", inp: "pub-pin", go: "pub-pin-go" }, $("pub-err"));
    if (!sp) return;
    const shopKey = await getShopAuthKey(sp);
    await postApi("unpublish", { tillId: shopProfile.tillId }, { "X-Ndalashi-Auth": shopKey });
    shopProfile.published = false;
    saveShop();
    stopBuyerOrdersPoll();
    $("pub-ok").textContent = t("unpublishedOk");
    $("pub-ok").hidden = false;
    renderPublishBar();
    renderBasketCheckout();
  } catch (e) {
    $("pub-err").textContent = e && e.message ? e.message : t("tryAgain");
    $("pub-err").hidden = false;
  }
}

let walletListingsSpark = "";

async function loadWalletListings() {
  $("pub-err").hidden = true;
  $("pub-ok").hidden = true;
  const box = $("wallet-listings");
  const rows = $("wallet-listings-rows");
  const empty = $("wallet-listings-empty");
  try {
    const sp = await ensureWalletReady({ box: "pub-pin-box", inp: "pub-pin", go: "pub-pin-go" }, $("pub-err"));
    if (!sp) return;
    const sparkAddress = typeof sp.sparkAddress === "function" ? await sp.sparkAddress().catch(() => "") : "";
    if (!sparkAddress) throw new Error(t("tryAgain"));
    walletListingsSpark = sparkAddress;
    const d = await apiFetch("shops");
    const mine = (Array.isArray(d.shops) ? d.shops : []).filter(
      (s) => String(s.sparkAddress || "").toLowerCase() === sparkAddress.toLowerCase()
    );
    rows.replaceChildren();
    for (const s of mine) {
      const row = document.createElement("div");
      row.className = "pos-row";
      const main = document.createElement("span");
      main.className = "pos-row-main";
      const name = document.createElement("span");
      name.className = "pos-row-name";
      name.textContent = s.name || s.tillId;
      const meta = document.createElement("span");
      meta.className = "pos-row-meta";
      const n = (s.catalog || []).length;
      meta.textContent = [s.town, `${n} ${n === 1 ? t("itemWord") : t("itemsWord")}`].filter(Boolean).join(" \u00b7 ");
      main.append(name, meta);
      const off = document.createElement("button");
      off.type = "button";
      off.className = "nd-btn ghost rm sm";
      off.textContent = t("takeOffline");
      off.addEventListener("click", () => deleteWalletListing(s.tillId, row));
      const right = document.createElement("span");
      right.className = "pos-row-right";
      right.append(off);
      row.append(main, right);
      rows.append(row);
    }
    empty.hidden = mine.length > 0;
    box.hidden = false;
  } catch (e) {
    $("pub-err").textContent = e && e.message ? e.message : t("tryAgain");
    $("pub-err").hidden = false;
  }
}

async function deleteWalletListing(tillId, row) {
  $("pub-err").hidden = true;
  $("pub-ok").hidden = true;
  try {
    const sp = await ensureWalletReady({ box: "pub-pin-box", inp: "pub-pin", go: "pub-pin-go" }, $("pub-err"));
    if (!sp) return;
    const shopKey = await getShopAuthKey(sp);
    await postApi("unpublish", { tillId, sparkAddress: walletListingsSpark }, { "X-Ndalashi-Auth": shopKey });
    row.remove();
    if (tillId === shopProfile.tillId) {
      shopProfile.published = false;
      saveShop();
      stopBuyerOrdersPoll();
      renderPublishBar();
      renderBasketCheckout();
    }
    $("wallet-listings-empty").hidden = $("wallet-listings-rows").children.length > 0;
    $("pub-ok").textContent = t("unpublishedOk");
    $("pub-ok").hidden = false;
  } catch (e) {
    $("pub-err").textContent = e && e.message ? e.message : t("tryAgain");
    $("pub-err").hidden = false;
  }
}

function orderBasketMap(order) {
  const map = {};
  for (const it of order.items || []) {
    const found = items.find((x) => x.name.toLowerCase() === String(it.name || "").toLowerCase());
    if (found) map[found.id] = (map[found.id] || 0) + (Number(it.qty) || 1);
  }
  return map;
}

function reserveOrderLocally(order) {
  if (orderLocks[order.id]) return;
  const map = orderBasketMap(order);
  for (const [id, qty] of Object.entries(map)) {
    items = StockBook.reserve(items, id, qty);
  }
  orderLocks[order.id] = { map, at: Date.now() };
  saveItems();
  saveOrderLocks();
  renderCatalogue();
  renderItems();
}

function releaseOrderLocally(orderId) {
  const lock = orderLocks[orderId];
  if (!lock) return;
  for (const [id, qty] of Object.entries(lock.map || {})) {
    items = StockBook.release(items, id, qty);
  }
  delete orderLocks[orderId];
  saveItems();
  saveOrderLocks();
  renderCatalogue();
  renderItems();
}

function settleOrderLocally(order) {
  const lock = orderLocks[order.id];
  const map = lock ? lock.map : orderBasketMap(order);
  if (lock) {
    for (const [id, qty] of Object.entries(lock.map || {})) {
      items = StockBook.release(items, id, qty);
    }
    delete orderLocks[order.id];
    saveOrderLocks();
  }
  if (Object.keys(map).length) {
    items = StockBook.applySale(items, map);
    saveItems();
  }
  if (!sales.some((s) => s.orderId === order.id)) {
    sales = [{
      at: new Date().toISOString(),
      orderId: order.id,
      lines: (order.items || []).map((it) => ({ id: "", name: it.name, qty: it.qty, price: it.price })),
      total: order.totalKes,
      kes: order.totalKes,
      sats: Number(order.sats) || 0,
    }, ...sales];
    saveSales();
  }
  if (Till.ding) Till.ding();
  renderCatalogue();
  renderItems();
  renderSales();
}

async function syncBuyerOrders(interactive) {
  if (!shopProfile.published || !shopProfile.tillId || isStaffMode()) return;
  try {
    let sp = await loadSpark();
    if (!walletUnlocked) {
      if (!sp.hasStoredWallet()) return;
      if (sp.hasPinWallet && sp.hasPinWallet()) {
        if (!interactive) {
          $("orders-pin-nudge").hidden = false;
          return;
        }
        $("orders-pin-nudge").hidden = true;
        $("basket-err").hidden = true;
        sp = await ensureWalletReady({ box: "orders-pin-box", inp: "orders-pin", go: "orders-pin-go" }, $("basket-err"));
        if (!sp) {
          $("orders-pin-nudge").hidden = false;
          return;
        }
        syncPublishedCatalogSilent();
      } else {
        await sp.openStoredWallet();
        walletUnlocked = true;
      }
    }
    $("orders-pin-nudge").hidden = true;
    $("orders-pin-box").hidden = true;
    const shopKey = await getShopAuthKey(sp);
    const res = await apiFetch(`orders?tillId=${encodeURIComponent(shopProfile.tillId)}&paidOnly=1`, {
      headers: { "X-Ndalashi-Auth": shopKey },
    });
    const rawOrders = Array.isArray(res.orders) ? res.orders : [];
    buyerOrders = rawOrders.filter((o) => o && PAID_ORDER_STATES.has(o.status));
    let newlyPaid = null;
    for (const o of buyerOrders) {
      if (!seenPaidOrders.includes(o.id)) {
        seenPaidOrders = [o.id, ...seenPaidOrders];
        saveSeenPaid();
        settleOrderLocally(o);
        if (o.status === "paid") newlyPaid = o;
      }
    }
    if (newlyPaid) {
      const alertEl = $("paid-order-alert");
      const rcNo = newlyPaid.receiptNo || newlyPaid.pickupCode || "";
      alertEl.textContent = `${t("newPaidAlert")}: ${kesFmt(newlyPaid.totalKes)}${rcNo ? ` · ${rcNo}` : ""}`;
      alertEl.hidden = false;
      try {
        if (typeof window.Notification === "function" && window.Notification.permission === "granted") {
          new window.Notification(shopProfile.name || "POS", { body: alertEl.textContent });
        }
      } catch {}
    }
    startBuyerOrdersPoll();
    updateSellBadge(true);
    if (activeView === "sell") renderBasketCheckout();
  } catch { /* non-blocking background refresh */ }
}

function startBuyerOrdersPoll() {
  if (!shopProfile.published || !shopProfile.tillId) { stopBuyerOrdersPoll(); return; }
  const wantMs = 6000;
  if (buyerOrdersPoll && buyerOrdersPollMs === wantMs) return;
  stopBuyerOrdersPoll();
  buyerOrdersPollMs = wantMs;
  buyerOrdersPoll = setInterval(syncBuyerOrders, wantMs);
}

function stopBuyerOrdersPoll() {
  if (buyerOrdersPoll) clearInterval(buyerOrdersPoll);
  buyerOrdersPoll = null;
  buyerOrdersPollMs = 0;
}

async function actBuyerOrder(order, action, extra) {
  basketErr = "";
  basketStatus = "";
  if (isStaffMode()) { openOwnerUnlock(); return; }
  try {
    const sp = await ensureWalletReady({ box: "pay-pin-box", inp: "pay-pin", go: "pay-pin-go" }, $("basket-err"));
    if (!sp) return;
    const shopKey = await getShopAuthKey(sp);
    const res = await postApi(`order/${encodeURIComponent(order.id)}/${action}`, {
      tillId: shopProfile.tillId,
      ...(extra || {}),
    }, { "X-Ndalashi-Auth": shopKey });
    const updated = res.order;
    if (updated) {
      buyerOrders = buyerOrders.map((x) => (x.id === updated.id ? updated : x));
      startBuyerOrdersPoll();
      updateSellBadge(false);
      renderBasketCheckout();
    }
  } catch (e) {
    basketErr = e && e.message ? e.message : t("tryAgain");
    renderBasketCheckout();
  }
}

function buyerOrderPillMeta(st) {
  const key = {
    requested: "ordNew", accepted: "ordAccepted", paid: "ordPaid", ready: "ordReady",
    out: "ordOut", done: "ordDone", declined: "ordDeclined", expired: "ordExpired", released: "ordReleased",
  }[st] || "ordNew";
  const tone = st === "requested" ? "new"
    : ["paid", "ready", "out", "done"].includes(st) ? "ok"
    : ["declined", "expired"].includes(st) ? "bad" : "";
  return { label: t(key), tone };
}

function openSellerReceipt(order) {
  if (!order || !window.NdalashiReceipt) return;
  viewingReceiptOrder = order;
  const host = $("seller-receipt-host");
  host.replaceChildren(window.NdalashiReceipt.buildCard(order, {
    lang,
    shopName: shopProfile.name || order.shopName || "POS",
    shopTown: shopProfile.town || order.shopTown || "",
    shopAddress: shopProfile.lightningAddress || "",
  }));
  showView("receipt");
}

function waPhoneDigits(raw) {
  let d = String(raw || "").replace(/[^0-9]/g, "");
  if (/^0[17]\d{8}$/.test(d)) d = `254${d.slice(1)}`;
  return d.length >= 10 && d.length <= 15 ? d : "";
}

function makeCommLink(href, label, external) {
  const a = document.createElement("a");
  a.className = "nd-btn ghost sm";
  a.href = href;
  a.textContent = label;
  if (external) {
    a.target = "_blank";
    a.rel = "noopener noreferrer";
  }
  return a;
}

function renderBuyerOrders() {
  const wrap = $("buyer-orders-wrap");
  const list = $("buyer-orders-list");
  list.replaceChildren();
  const has = buyerOrders.length > 0;
  const hasBasketNow = StockBook.basketTotal(items, basket).lines.length > 0;
  wrap.hidden = !has || (hasBasketNow && ordersSeg !== "online");
  if (!has) return;
  $("buyer-orders-count").textContent = String(buyerOrders.length);

  for (const o of buyerOrders) {
    if (!PAID_ORDER_STATES.has(o.status)) continue;
    const card = document.createElement("div");
    card.className = o.status === "paid" ? "order-card new" : "order-card";
    card.dataset.buyerOrder = o.id;

    const top = document.createElement("div");
    top.className = "order-top";
    const buyer = document.createElement("span");
    buyer.className = "order-buyer";
    buyer.textContent = [o.customerName, o.customerPhone].filter(Boolean).join(" · ");
    const pm = buyerOrderPillMeta(o.status);
    const pill = document.createElement("span");
    pill.className = pm.tone ? `order-pill ${pm.tone}` : "order-pill";
    pill.textContent = pm.label;
    top.append(buyer, pill);

    const itemsLine = document.createElement("div");
    itemsLine.className = "order-meta";
    itemsLine.textContent = (o.items || []).map((it) => `${it.qty} x ${it.name}`).join(", ");

    const meta = document.createElement("div");
    meta.className = "order-meta";
    const ful = o.fulfilment === "delivery" ? t("deliveryWord") : t("pickupWord");
    const amt = o.sats ? `${kesFmt(o.totalKes)} (${Number(o.sats).toLocaleString("en-US")} ${t("satsUnit")})` : kesFmt(o.totalKes);
    const codePart = o.pickupCode && ["accepted", "paid", "ready", "out", "done"].includes(o.status)
      ? `${t("pickupCodeShort")}: ${o.pickupCode}`
      : "";
    const rcPart = o.receiptNo && ["paid", "ready", "out", "done"].includes(o.status) ? o.receiptNo : "";
    meta.textContent = [amt, ful, codePart, rcPart].filter(Boolean).join(" · ");

    card.append(top, itemsLine, meta);
    if (o.riderName && ["out", "done"].includes(o.status)) {
      const rInfo = document.createElement("div");
      rInfo.className = "order-meta";
      rInfo.textContent = [o.riderName, o.riderPhone].filter(Boolean).join(" · ");
      card.append(rInfo);
    }
    if (o.status === "done" && o.confirmedBy === "buyer") {
      const cf = document.createElement("div");
      cf.className = "order-meta";
      cf.textContent = `✓ ${t("confirmedByBuyer")}`;
      card.append(cf);
    }
    if (o.note) {
      const note = document.createElement("div");
      note.className = "order-meta";
      note.textContent = o.note;
      card.append(note);
    }
    if (o.deliveryPin && /^https:\/\//i.test(o.deliveryPin)) {
      const pinA = document.createElement("a");
      pinA.className = "nd-link";
      pinA.href = o.deliveryPin;
      pinA.target = "_blank";
      pinA.rel = "noopener noreferrer";
      pinA.textContent = t("openMapPin");
      card.append(pinA);
    }

    // 1-tap Seller <-> Rider <-> Buyer dispatch & coordination links
    const commBtns = document.createElement("div");
    commBtns.className = "order-btns";
    const itemsText = (o.items || []).map((it) => `${it.qty} x ${it.name}`).join(", ");
    if (o.status === "out" && o.riderPhone) {
      const rDigits = waPhoneDigits(o.riderPhone);
      if (rDigits) {
        const dispatchMsg = [
          `${shopProfile.name || "POS"} · Delivery ${o.receiptNo || o.pickupCode || ""}`,
          `Items: ${itemsText}`,
          `Buyer: ${[o.customerName, o.customerPhone].filter(Boolean).join(" · ")}`,
          o.deliveryPin ? `Pin: ${o.deliveryPin}` : "",
          o.pickupCode ? `${t("handoverCodeLabel")}: ${o.pickupCode}` : "",
        ].filter(Boolean).join("\n");
        const waR = makeCommLink(`https://wa.me/${rDigits}?text=${encodeURIComponent(dispatchMsg)}`, t("msgRiderBtn"), true);
        waR.dataset.ordMsgRider = o.id;
        commBtns.append(waR);
      }
      if (/^[0-9+\s-]{6,20}$/.test(o.riderPhone)) {
        const callR = makeCommLink(`tel:${o.riderPhone.replace(/\s+/g, "")}`, t("callRiderBtn"), false);
        callR.dataset.ordCallRider = o.id;
        commBtns.append(callR);
      }
    }
    if (["paid", "ready", "out"].includes(o.status) && o.customerPhone) {
      const bDigits = waPhoneDigits(o.customerPhone);
      if (bDigits) {
        const buyerMsg = [
          `${shopProfile.name || "POS"} · ${o.receiptNo || o.pickupCode || ""}`,
          o.status === "out" && o.riderName
            ? `Your order is on the way with ${o.riderName}${o.riderPhone ? ` (${o.riderPhone})` : ""}.`
            : o.status === "ready"
              ? "Your order is ready for pickup."
              : "Payment received. We are preparing your order.",
          o.pickupCode ? `${t("handoverCodeLabel")}: ${o.pickupCode}` : "",
        ].filter(Boolean).join("\n");
        const waB = makeCommLink(`https://wa.me/${bDigits}?text=${encodeURIComponent(buyerMsg)}`, t("msgBuyerBtn"), true);
        waB.dataset.ordMsgBuyer = o.id;
        commBtns.append(waB);
      }
    }
    if (commBtns.childNodes.length) card.append(commBtns);

    const btns = document.createElement("div");
    btns.className = "order-btns";
    if (o.status === "paid") {
      if (o.fulfilment === "delivery") {
        const stack = document.createElement("div");
        stack.className = "rider-stack";
        const rIn = document.createElement("input");
        rIn.placeholder = t("riderPlaceholder");
        rIn.maxLength = 60;
        rIn.dataset.riderName = o.id;
        const pRow = document.createElement("div");
        pRow.className = "rider-row";
        const pIn = document.createElement("input");
        pIn.placeholder = t("riderPhonePlaceholder");
        pIn.setAttribute("inputmode", "tel");
        pIn.maxLength = 20;
        pIn.dataset.riderPhone = o.id;
        const go = document.createElement("button");
        go.type = "button"; go.className = "nd-btn sm"; go.dataset.ordAdvance = o.id;
        go.textContent = t("sendRider");
        go.addEventListener("click", () => actBuyerOrder(o, "advance", { riderName: rIn.value.trim(), riderPhone: pIn.value.trim() }));
        pRow.append(pIn, go);
        stack.append(rIn, pRow);
        card.append(stack);
      } else {
        const rdy = document.createElement("button");
        rdy.type = "button"; rdy.className = "nd-btn"; rdy.dataset.ordAdvance = o.id;
        rdy.textContent = t("readyPickup");
        rdy.addEventListener("click", () => actBuyerOrder(o, "advance"));
        btns.append(rdy);
      }
    } else if (o.status === "ready" || o.status === "out") {
      const doneBtn = document.createElement("button");
      doneBtn.type = "button"; doneBtn.className = "nd-btn"; doneBtn.dataset.ordAdvance = o.id;
      doneBtn.textContent = o.status === "ready" ? t("collectedOrder") : t("completeOrder");
      doneBtn.addEventListener("click", () => actBuyerOrder(o, "advance"));
      btns.append(doneBtn);
    }
    if (["paid", "ready", "out", "done"].includes(o.status) && window.NdalashiReceipt) {
      const rcBtn = document.createElement("button");
      rcBtn.type = "button"; rcBtn.className = "nd-btn ghost"; rcBtn.dataset.ordReceipt = o.id;
      rcBtn.textContent = t("viewReceiptBtn");
      rcBtn.addEventListener("click", () => openSellerReceipt(o));
      btns.append(rcBtn);
    }
    if (btns.childNodes.length) card.append(btns);
    list.append(card);
  }
}

function addItemFromForm() {
  const err = $("items-err");
  const name = $("item-name").value.trim();
  const price = Number($("item-price").value.replace(/[^0-9.]/g, ""));
  const stockRaw = $("item-stock").value.trim();
  const stock = stockRaw === "" ? 10 : Number(stockRaw.replace(/[^0-9]/g, ""));
  if (!name || !Number.isFinite(price) || price < 0 || !Number.isFinite(stock) || stock < 0) {
    err.textContent = t("itemErr");
    err.hidden = false;
    return;
  }
  const rawReorder = $("item-reorder").value.trim();
  const rawReorderQty = $("item-reorder-qty").value.trim();
  const rawSupId = $("item-supplier").value.trim();
  const itemPayload = { name, price, stock, code: $("item-code").value };
  if (rawReorder !== "") {
    const ra = Math.max(0, Math.floor(Number(rawReorder.replace(/[^0-9]/g, "")) || 0));
    itemPayload.reorderAt = ra;
  }
  if (rawReorderQty !== "") {
    const rq = Math.max(1, Math.floor(Number(rawReorderQty.replace(/[^0-9]/g, "")) || 0));
    if (rq > 0) itemPayload.reorderQty = rq;
  }
  if (rawSupId) itemPayload.supplierId = rawSupId;
  if (window.NdalashiSupply && window.NdalashiSupply.isSupplyTier()) {
    const rawMoq = $("item-moq").value.trim();
    if (rawMoq) {
      const mq = Math.floor(Number(rawMoq.replace(/[^0-9]/g, "")) || 0);
      if (mq >= 2) itemPayload.moq = mq;
    }
    const rawTiers = $("item-tiers").value.trim();
    if (rawTiers && StockBook.parseTiers) {
      const ts = StockBook.parseTiers(rawTiers);
      if (ts.length) itemPayload.tiers = ts;
    }
    const rawRoute = $("item-route").value.trim();
    if (rawRoute) itemPayload.route = rawRoute;
    const rawBatch = $("item-batch").value.trim();
    if (rawBatch) itemPayload.batchNo = rawBatch;
    if ($("item-is-raw").checked) itemPayload.isRaw = true;
  }
  if (window.NdalashiService && window.NdalashiService.isServiceFace()) {
    const rawGen = $("item-generic").value.trim();
    if (rawGen) itemPayload.generic = rawGen;
    const rawExp = $("item-expiry").value.trim();
    if (rawExp) itemPayload.expiry = rawExp;
    const rawPhBat = $("item-pharma-batch").value.trim();
    if (rawPhBat) itemPayload.batchNo = rawPhBat;
    if ($("item-controlled").checked) itemPayload.controlled = true;
    const rawDur = $("item-duration").value.trim();
    if (rawDur) {
      const dm = Math.floor(Number(rawDur.replace(/[^0-9]/g, "")) || 0);
      if (dm >= 1) itemPayload.durationMin = dm;
    }
    const rawProj = $("item-project-code").value.trim();
    if (rawProj) itemPayload.projectCode = rawProj;
  }
  err.hidden = true;
  items = StockBook.addItem(items, itemPayload);
  saveItems();
  const added = items[items.length - 1];
  if (window.NdalashiTeam) {
    window.NdalashiTeam.reportEvent({
      kind: added && StockBook.lowState(added) !== "ok" ? "low_stock" : "stock",
      itemName: name,
      stock,
      reorderAt: itemPayload.reorderAt !== undefined ? itemPayload.reorderAt : StockBook.LOW,
      note: `${t("stock")} ${stock} · ${kesFmt(price)}`,
    });
  }
  if (added && StockBook.lowState(added) !== "ok" && window.NdalashiRestock) {
    window.NdalashiRestock.checkAutoRestock(added);
  }
  $("item-name").value = "";
  $("item-price").value = "";
  $("item-stock").value = "";
  $("item-code").value = "";
  $("item-reorder").value = "";
  $("item-reorder-qty").value = "";
  $("item-moq").value = "";
  $("item-tiers").value = "";
  $("item-route").value = "";
  $("item-batch").value = "";
  $("item-is-raw").checked = false;
  $("item-generic").value = "";
  $("item-expiry").value = "";
  $("item-pharma-batch").value = "";
  $("item-controlled").checked = false;
  $("item-duration").value = "";
  $("item-project-code").value = "";
  $("item-supplier").value = "";
  setAddFormOpen(false);
  renderCatalogue();
}

function kesOf(raw) {
  let v = String(raw || "").replace(/\s/g, "");
  v = v.includes(".") || /,\d{3}([^0-9]|$)/.test(v) ? v.replace(/,/g, "") : v.replace(/,/g, ".");
  const val = Number(v.replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(val) || val <= 0) return null;
  return Math.round(val);
}

function refreshQuickPay() {
  const kes = kesOf($("quick-amount").value);
  $("quick-err").hidden = true;
  $("btn-quick-pay").disabled = !(kes > 0);
  $("btn-quick-pay").textContent = kes > 0 ? `${t("pay")} · ${kesFmt(kes)}` : t("pay");
}

let calcExpr = "";
let calcPendingVal = 0;

// Pure arithmetic evaluator for the Quick sale calculator (+, -, *, /, decimals).
// Never uses eval or Function.
function evalCalcExpr(raw) {
  const cleaned = String(raw || "").replace(/\s+/g, "").replace(/[+\-*/.]+$/, "");
  if (!cleaned) return null;
  const tokens = cleaned.match(/\d+(?:\.\d+)?|[+\-*/]/g);
  if (!tokens || tokens.join("") !== cleaned) return null;
  const nums = [];
  const ops = [];
  let expectNum = true;
  for (const tok of tokens) {
    if (expectNum) {
      const n = Number(tok);
      if (!Number.isFinite(n)) return null;
      nums.push(n);
      expectNum = false;
    } else {
      if (!"+-*/".includes(tok)) return null;
      ops.push(tok);
      expectNum = true;
    }
  }
  if (expectNum || nums.length !== ops.length + 1) return null;
  // Pass 1: * and /
  const n2 = [nums[0]];
  const o2 = [];
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    const rhs = nums[i + 1];
    if (op === "*") n2[n2.length - 1] = n2[n2.length - 1] * rhs;
    else if (op === "/") {
      if (rhs === 0) return null;
      n2[n2.length - 1] = n2[n2.length - 1] / rhs;
    } else {
      o2.push(op);
      n2.push(rhs);
    }
  }
  // Pass 2: + and -
  let total = n2[0];
  for (let i = 0; i < o2.length; i++) {
    total = o2[i] === "+" ? total + n2[i + 1] : total - n2[i + 1];
  }
  return Number.isFinite(total) ? total : null;
}

function prettyCalcExpr(raw) {
  return String(raw || "").replace(/\*/g, " \u00d7 ").replace(/\//g, " \u00f7 ").replace(/\+/g, " + ").replace(/-/g, " - ");
}

function hideCalcPrompt() {
  calcPendingVal = 0;
  $("calc-prompt").hidden = true;
}

function renderCalc() {
  $("calc-expr").textContent = prettyCalcExpr(calcExpr);
  const res = evalCalcExpr(calcExpr);
  const rounded = res !== null && res > 0 ? Math.round(res) : 0;
  if (!calcExpr) {
    $("calc-val").textContent = "0";
  } else if (res === null) {
    $("calc-val").textContent = calcExpr;
  } else {
    const disp = Number.isInteger(res) ? res.toLocaleString("en-US") : (Math.round(res * 100) / 100).toLocaleString("en-US");
    $("calc-val").textContent = disp;
  }
  const useBtn = $("btn-calc-use");
  useBtn.disabled = !(rounded > 0);
  useBtn.textContent = rounded > 0 ? `${t("calcInsert")} · ${kesFmt(rounded)}` : t("calcInsert");
}

function resetCalc() {
  calcExpr = "";
  hideCalcPrompt();
  renderCalc();
}

function pressCalcKey(key) {
  $("quick-err").hidden = true;
  hideCalcPrompt();
  if (key === "C") {
    calcExpr = "";
    renderCalc();
    return;
  }
  if (key === "BS") {
    calcExpr = calcExpr.slice(0, -1);
    renderCalc();
    return;
  }
  if (key === "=") {
    const res = evalCalcExpr(calcExpr);
    if (res === null) {
      $("quick-err").textContent = t("calcErr");
      $("quick-err").hidden = false;
      return;
    }
    const clean = Math.round(res * 100) / 100;
    calcExpr = clean > 0 ? String(clean) : "";
    renderCalc();
    return;
  }
  if ("+-*/".includes(key)) {
    if (!calcExpr) return;
    if ("+-*/".includes(calcExpr.slice(-1))) calcExpr = calcExpr.slice(0, -1) + key;
    else calcExpr += key;
    renderCalc();
    return;
  }
  if (key === ".") {
    const curSeg = calcExpr.split(/[+\-*/]/).pop() || "";
    if (curSeg.includes(".")) return;
    calcExpr += curSeg ? "." : "0.";
    renderCalc();
    return;
  }
  if (/^(?:[0-9]|00)$/.test(key)) {
    if (calcExpr.length >= 32) return;
    const curSeg = calcExpr.split(/[+\-*/]/).pop() || "";
    if (curSeg === "0") calcExpr = calcExpr.slice(0, -1) + (key === "00" ? "0" : key);
    else if (!curSeg && key === "00") calcExpr += "0";
    else calcExpr += key;
    renderCalc();
  }
}

function insertCalcTotal() {
  const res = evalCalcExpr(calcExpr);
  const rounded = res !== null && res > 0 ? Math.round(res) : 0;
  if (!(rounded > 0)) {
    $("quick-err").textContent = t("calcErr");
    $("quick-err").hidden = false;
    return;
  }
  const existing = kesOf($("quick-amount").value);
  if (!(existing > 0)) {
    $("quick-amount").value = String(rounded);
    refreshQuickPay();
    resetCalc();
    return;
  }
  calcPendingVal = rounded;
  $("calc-prompt-text").textContent = t("calcPromptMsg")
    .replace("{cur}", kesFmt(existing))
    .replace("{val}", kesFmt(rounded));
  $("btn-calc-add").textContent = `${t("calcAdd")} (+${kesFmt(rounded)})`;
  $("btn-calc-replace").textContent = `${t("calcReplace")} (${kesFmt(rounded)})`;
  $("calc-prompt").hidden = false;
}

function openQuickSale() {
  $("quick-amount").value = "";
  $("quick-err").hidden = true;
  resetCalc();
  refreshQuickPay();
  showView("quick");
}

function askPin(boxId, inputId, goId) {
  return new Promise((resolve) => {
    const box = $(boxId);
    const inp = $(inputId);
    const go = $(goId);
    box.hidden = false;
    inp.value = "";
    inp.focus();
    const done = (v) => {
      box.hidden = true;
      go.onclick = null;
      inp.onkeydown = null;
      resolve(v);
    };
    go.onclick = () => done(inp.value.trim());
    inp.onkeydown = (e) => { if (e.key === "Enter") done(inp.value.trim()); };
  });
}

async function ensureWalletReady(pinIds, errEl) {
  const sp = await loadSpark();
  if (walletUnlocked) return sp;
  if (!sp.hasStoredWallet()) {
    await sp.createWallet();
    walletUnlocked = true;
    return sp;
  }
  if (sp.hasPinWallet && sp.hasPinWallet()) {
    const pin = await askPin(pinIds.box, pinIds.inp, pinIds.go);
    if (!pin) return null;
    try {
      await sp.unlockWithPin(pin);
      walletUnlocked = true;
      return sp;
    } catch {
      errEl.textContent = t("pinErr");
      errEl.hidden = false;
      return null;
    }
  }
  try {
    await sp.openStoredWallet();
    walletUnlocked = true;
    return sp;
  } catch (e) {
    if (e && e.code === "NEED_PIN") {
      const pin = await askPin(pinIds.box, pinIds.inp, pinIds.go);
      if (!pin) return null;
      try {
        await sp.unlockWithPin(pin);
        walletUnlocked = true;
        return sp;
      } catch {
        errEl.textContent = t("pinErr");
        errEl.hidden = false;
        return null;
      }
    }
    throw e;
  }
}

function renderQrInto(el, invoice) {
  const qr = qrcode(0, "H");
  qr.addData(String(invoice || "").toUpperCase());
  qr.make();
  const svgText = qr.createSvgTag({ cellSize: 8, margin: 0, scalable: true }).replace('fill="black"', 'fill="#1d1d1f"');
  const doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
  const svg = doc.documentElement;
  if (!svg || svg.nodeName !== "svg") {
    el.replaceChildren();
    throw new Error(t("tryAgain"));
  }
  const wrap = document.createElement("div");
  wrap.className = "tq";
  const mid = document.createElement("div");
  mid.className = "tq-mid";
  const logo = document.createElement("img");
  logo.src = "/assets/logo.png";
  logo.alt = "";
  logo.width = 325;
  logo.height = 119;
  mid.append(logo);
  wrap.append(document.importNode(svg, true), mid);
  el.replaceChildren(wrap);
}

function orderSummaryText(lines) {
  return (lines || []).map((l) => `${l.qty} x ${l.name}`).join(", ");
}

async function startPayment(order) {
  if (!order.serviceMeta && window.NdalashiService && window.NdalashiService.isServiceFace()) {
    order = { ...order, serviceMeta: window.NdalashiService.captureCheckoutMeta(order.kes) };
  }
  pendingOrder = order;
  showView("pay");
  const myRun = payRunId;
  $("pay-summary").textContent = orderSummaryText(order.lines);
  $("pay-kes").textContent = kesFmt(order.kes);
  $("pay-sats").textContent = "";
  $("pay-bal").hidden = true;
  $("pay-qr").hidden = true;
  $("pay-actions").hidden = true;
  $("pay-copied").hidden = true;
  $("pay-pin-box").hidden = true;
  $("pay-err").hidden = true;
  $("btn-pay-retry").hidden = true;
  $("pay-wait").textContent = t("preparingPay");

  try {
    let sats = 0;
    let inv = null;
    let pollStatusFn = null;

    if (isStaffMode()) {
      const delegated = await postApi("till-invoice", { lnName: staffLnName(), amount: order.kes });
      if (myRun !== payRunId) return;
      sats = Number(delegated.sats);
      if (!(sats > 0) || !delegated.invoice || !delegated.id) throw new Error(t("tryAgain"));
      inv = { id: delegated.id, invoice: delegated.invoice };
      pollStatusFn = async () => {
        const res = await apiFetch(`till-invoice/${encodeURIComponent(inv.id)}`);
        return res && res.status ? res.status : "unknown";
      };
    } else {
      const sp = await ensureWalletReady({ box: "pay-pin-box", inp: "pay-pin", go: "pay-pin-go" }, $("pay-err"));
      if (myRun !== payRunId) return;
      if (!sp) {
        $("pay-wait").textContent = "";
        $("btn-pay-retry").hidden = false;
        return;
      }
      if (typeof sp.balanceSats === "function") {
        sp.balanceSats().then((bal) => {
          if (myRun !== payRunId) return;
          $("pay-bal").textContent = `${Number(bal || 0).toLocaleString("en-US")} ${t("satsUnit")}`;
          $("pay-bal").hidden = false;
        }).catch(() => {});
      }
      const quote = await postApi("wallet-quote", { amount: order.kes });
      if (myRun !== payRunId) return;
      sats = Number(quote.sats);
      if (!(sats > 0)) throw new Error(t("tryAgain"));
      inv = await sp.createInvoice(sats);
      if (myRun !== payRunId) return;
      if (!inv || !inv.invoice || !inv.id) throw new Error(t("tryAgain"));
      pollStatusFn = () => sp.invoiceStatus(inv.id);
    }

    $("pay-sats").textContent = `${sats.toLocaleString("en-US")} ${t("satsUnit")}`;
    renderQrInto($("pay-qr"), inv.invoice);
    $("pay-qr").hidden = false;
    $("pay-actions").hidden = false;
    $("btn-open-wallet").href = "lightning:" + inv.invoice;
    $("btn-copy").onclick = async () => {
      await Till.copyText(inv.invoice);
      $("pay-copied").textContent = t("copied");
      $("pay-copied").hidden = false;
    };
    $("pay-wait").textContent = t("waitingPay");

    let polls = 0;
    const tick = async () => {
      if (myRun !== payRunId) return;
      polls++;
      let st = "unknown";
      try { st = await pollStatusFn(); } catch { st = "unknown"; }
      if (myRun !== payRunId) return;
      if (st === "paid") {
        stopPoll();
        completeSale(order, sats);
        return;
      }
      if (st === "failed") {
        stopPoll();
        $("pay-wait").textContent = "";
        $("pay-err").textContent = t("failedPay");
        $("pay-err").hidden = false;
        $("btn-pay-retry").hidden = false;
        return;
      }
      if (polls >= 100) {
        stopPoll();
        $("pay-wait").textContent = t("stillWaiting");
        const again = document.createElement("button");
        again.type = "button";
        again.className = "nd-link";
        again.textContent = t("checkAgain");
        again.addEventListener("click", () => {
          again.remove();
          polls = 0;
          $("pay-wait").textContent = t("waitingPay");
          payPoll = setInterval(tick, 3000);
          tick();
        });
        $("pay-wait").append(" ", again);
      }
    };
    payPoll = setInterval(tick, 3000);
    tick();
  } catch (e) {
    if (myRun !== payRunId) return;
    $("pay-wait").textContent = "";
    $("pay-err").textContent = e && e.message ? e.message : t("tryAgain");
    $("pay-err").hidden = false;
    $("btn-pay-retry").hidden = false;
  }
}

function completeSale(order, sats) {
  if (Till.ding) Till.ding();
  const actor = window.NdalashiTeam ? window.NdalashiTeam.actorMeta() : { staffId: "owner", staffName: t("ownerLabel"), roleName: t("ownerLabel") };
  const soldIds = order.basketSnapshot ? Object.keys(order.basketSnapshot) : [];
  if (order.basketSnapshot) {
    items = StockBook.applySale(items, order.basketSnapshot);
    saveItems();
    basket = {};
    saveBasket();
    updateSellBadge(false);
  }
  const saleEventId = window.NdalashiTeam
    ? window.NdalashiTeam.reportEvent({
      kind: "sale",
      kes: order.kes,
      sats,
      staffId: actor.staffId,
      staffName: actor.staffName,
      roleName: actor.roleName,
      note: orderSummaryText(order.lines),
    })
    : "";
  const saleRec = {
    at: new Date().toISOString(),
    eventId: saleEventId,
    lines: order.lines,
    total: order.kes,
    kes: order.kes,
    sats,
    staffId: actor.staffId,
    staffName: actor.staffName,
    roleName: actor.roleName,
  };
  if (order.serviceMeta) saleRec.serviceMeta = order.serviceMeta;
  sales = [saleRec, ...sales];
  saveSales();
  if (window.NdalashiService && order.serviceMeta) {
    window.NdalashiService.onSalePaid(saleRec);
  }
  if (window.NdalashiTeam) {
    for (const id of soldIds) {
      const it = items.find((x) => x.id === id);
      if (it && StockBook.lowState(it) !== "ok") {
        window.NdalashiTeam.reportEvent({
          kind: "low_stock",
          itemName: it.name,
          stock: it.stock,
          reorderAt: StockBook.reorderLimit ? StockBook.reorderLimit(it) : StockBook.LOW,
          note: `${t("stock")} ${it.stock}`,
        });
        if (window.NdalashiRestock) window.NdalashiRestock.checkAutoRestock(it);
      }
    }
  }
  pendingOrder = null;
  lastPaid = { kes: order.kes, sats, lines: order.lines };
  renderPaid();
  showView("paid");
  if (!isStaffMode()) {
    loadSpark().then((sp) => (sp && typeof sp.balanceSats === "function" ? sp.balanceSats() : null)).then((bal) => {
      if (bal === null || bal === undefined) return;
      $("paid-bal").textContent = `${t("balLabel")}: ${Number(bal || 0).toLocaleString("en-US")} ${t("satsUnit")}`;
      $("paid-bal").hidden = false;
    }).catch(() => {});
  }
}

function renderPaid() {
  if (!lastPaid) return;
  $("paid-title").textContent = t("paid");
  $("paid-kes").textContent = kesFmt(lastPaid.kes);
  $("paid-sats").textContent = lastPaid.sats ? `${Number(lastPaid.sats).toLocaleString("en-US")} ${t("satsUnit")}` : "";
  $("paid-summary").textContent = orderSummaryText(lastPaid.lines);
  $("paid-bal").hidden = true;
  $("paid-backup-hint").hidden = wordsSaved() || isStaffMode();
}

function localDateTime(d) {
  const p2 = (n) => String(n).padStart(2, "0");
  return {
    date: `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`,
    time: `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`,
  };
}

function renderSales() {
  const list = $("sales-list");
  list.replaceChildren();
  let totalKes = 0;
  let totalSats = 0;
  for (const s of sales) {
    totalKes += Number(s.total) || 0;
    totalSats += Number(s.sats) || 0;
  }
  $("sales-today-kes").textContent = kesFmt(totalKes);
  $("sales-today-meta").textContent = sales.length
    ? `${sales.length} · ${totalSats.toLocaleString("en-US")} ${t("satsUnit")}`
    : "";
  $("export-row").hidden = sales.length === 0;
  $("backup-reminder").hidden = !((sales.length > 0 || shopProfile.published) && !wordsSaved() && !isStaffMode());
  syncRoleUi();

  if (!sales.length) {
    const p = document.createElement("p");
    p.className = "nd-sub";
    p.textContent = t("noSales");
    list.append(p);
    return;
  }
  for (const s of sales) {
    const row = document.createElement("div");
    row.className = "sale-row";
    const top = document.createElement("div");
    top.className = "sale-row-top";
    const amt = document.createElement("span");
    amt.textContent = kesFmt(s.total);
    const sats = document.createElement("span");
    sats.className = "sale-row-sub";
    sats.textContent = s.sats ? `${Number(s.sats).toLocaleString("en-US")} ${t("satsUnit")}` : "";
    top.append(amt, sats);

    const sub = document.createElement("div");
    sub.className = "sale-row-sub";
    const d = new Date(s.at);
    const when = Number.isNaN(d.getTime()) ? "" : d.toLocaleString();
    const who = s.staffName && s.staffId && s.staffId !== "owner" ? s.staffName : "";
    sub.textContent = [when, who, orderSummaryText(s.lines)].filter(Boolean).join(" · ");
    row.append(top, sub);
    list.append(row);
  }
}

function csvCell(v) {
  let str = String(v ?? "");
  if (/^\s*[=+\-@]/.test(str) && !/^[+-]\d+(?:\.\d+)?$/.test(str.trim())) str = `'${str}`;
  return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function downloadCsv() {
  if (!sales.length) return;
  const hasRef = sales.some((s) => s && s.serviceMeta && (s.serviceMeta.ref || s.serviceMeta.assignedTo));
  const head = hasRef ? "date,time,items,quantity,total_kes,sats,project_ref,handler" : "date,time,items,quantity,total_kes,sats";
  const rows = sales.map((s) => {
    const d = new Date(s.at);
    const { date, time } = Number.isNaN(d.getTime()) ? { date: "", time: "" } : localDateTime(d);
    const lines = s.lines || [];
    const itemsCell = lines.map((l) => `${l.qty} x ${l.name}`).join("; ");
    const qty = lines.reduce((a, l) => a + (Number(l.qty) || 0), 0);
    const cols = [date, time, itemsCell, qty, s.total ?? "", s.sats ?? ""];
    if (hasRef) cols.push(s.serviceMeta?.ref || "", s.serviceMeta?.assignedTo || s.staffName || "");
    return cols.map(csvCell).join(",");
  });
  const blob = new Blob([[head, ...rows].join("\n") + "\n"], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = `ndalashi-sales-${localDateTime(new Date()).date}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function printSales() {
  if (!sales.length) return;
  const sheet = $("sales-print");
  sheet.replaceChildren();
  const h = document.createElement("h1");
  h.textContent = "Ndalashi - Sales History";
  const table = document.createElement("table");
  const thead = document.createElement("thead");
  const hr = document.createElement("tr");
  for (const label of ["Date", "Time", "Items", "Total (KSh)", "Sats"]) {
    const th = document.createElement("th");
    th.textContent = label;
    hr.append(th);
  }
  thead.append(hr);
  const tbody = document.createElement("tbody");
  for (const s of [...sales].reverse()) {
    const d = new Date(s.at);
    const { date, time } = Number.isNaN(d.getTime()) ? { date: "", time: "" } : localDateTime(d);
    const tr = document.createElement("tr");
    for (const val of [date, time, orderSummaryText(s.lines), kesFmt(s.total), s.sats ? String(s.sats) : ""]) {
      const td = document.createElement("td");
      td.textContent = val;
      tr.append(td);
    }
    tbody.append(tr);
  }
  table.append(thead, tbody);
  const totalP = document.createElement("p");
  totalP.textContent = `Total: ${kesFmt(sales.reduce((sum, s) => sum + (Number(s.total) || 0), 0))}`;
  sheet.append(h, table, totalP);
  window.print();
}

const BOOK_APP = "altradits-ndalashi-book";
const BOOK_VERSION = 1;
const BOOK_KEYS = ["nd.items", "nd.basket", "nd.sales", "nd.lang"];

function downloadBookBackup() {
  const data = {};
  for (const k of BOOK_KEYS) { try { data[k] = localStorage.getItem(k); } catch {} }
  const payload = { app: BOOK_APP, version: BOOK_VERSION, exportedAt: new Date().toISOString(), data };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = `ndalashi-backup-${localDateTime(new Date()).date}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

async function restoreBookFile(file) {
  $("backup-file").value = "";
  const errEl = $("backup-err");
  errEl.hidden = true;
  let parsed;
  try { parsed = JSON.parse(await file.text()); } catch { errEl.textContent = t("backupBad"); errEl.hidden = false; return; }
  const ver = Number(parsed && parsed.version);
  if (!parsed || parsed.app !== BOOK_APP || !parsed.data || typeof parsed.data !== "object" || !(ver >= 1) || ver > BOOK_VERSION) {
    errEl.textContent = t("backupBad"); errEl.hidden = false; return;
  }
  const d = parsed.data;
  const arr = (v) => { try { const x = JSON.parse(v || "[]"); return Array.isArray(x) ? x : null; } catch { return null; } };
  const cleanItems = arr(d["nd.items"]);
  const cleanSales = arr(d["nd.sales"]);
  let cleanBasket = {};
  try {
    const b = JSON.parse(d["nd.basket"] || "{}");
    if (b && typeof b === "object" && !Array.isArray(b)) cleanBasket = b;
  } catch {}
  if (!cleanItems || !cleanSales) { errEl.textContent = t("backupBad"); errEl.hidden = false; return; }
  if (!window.confirm(t("restoreConfirm"))) return;
  items = StockBook.sanitize(cleanItems);
  // Preserve every paid sale already recorded on this phone; merge imported sales without ever erasing existing paid transactions.
  const saleKey = (s) => s.orderId || `${s.at || ""}|${s.kes || s.total || 0}|${s.sats || 0}`;
  const seen = new Set(sales.map(saleKey));
  const merged = cleanSales.filter((o) => o && typeof o === "object" && !seen.has(saleKey(o)));
  sales = [...sales, ...merged].sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));
  basket = cleanBasket;
  saveItems(); saveSales(); saveBasket();
  if (d["nd.lang"] === "sw" || d["nd.lang"] === "en") localStorage.setItem("nd.lang", d["nd.lang"]);
  updateSellBadge(false);
  renderCatalogue(); renderItems(); renderBasketCheckout(); renderSales();
}

function showWordsList(words) {
  const grid = $("backup-words");
  grid.replaceChildren();
  const list = String(words || "").trim().split(/\s+/).filter(Boolean);
  list.forEach((w, idx) => {
    const chip = document.createElement("div");
    chip.className = "word-chip";
    const num = document.createElement("span");
    num.className = "word-num";
    num.textContent = `${idx + 1}.`;
    const txt = document.createElement("span");
    txt.textContent = w;
    chip.append(num, txt);
    grid.append(chip);
  });
  grid.hidden = false;
  $("backup-actions").hidden = false;
  $("btn-prepare-backup").hidden = true;
  $("btn-copy-words").onclick = async () => {
    await Till.copyText(list.join(" "));
    $("backup-status").textContent = t("copied");
    $("backup-status").hidden = false;
  };
}

async function openRecoveryBackup(customNotice) {
  showView("backup");
  $("backup-words").hidden = true;
  $("backup-actions").hidden = true;
  $("backup-pin-box").hidden = true;
  $("backup-status").hidden = true;
  $("recovery-err").hidden = true;
  $("btn-prepare-backup").hidden = true;
  $("backup-ln-box").hidden = true;
  $("backup-ln-name").value = "";
  $("backup-ln-ok").hidden = true;
  $("backup-ln-err").hidden = true;
  $("backup-next-actions").hidden = true;
  $("btn-backup-hide").hidden = true;
  $("backup-intro").textContent = typeof customNotice === "string" && customNotice ? customNotice : t("backupIntro");

  try {
    const sp = await loadSpark();
    if (!sp.hasStoredWallet()) {
      $("backup-intro").textContent = t("backupNotReady");
      $("btn-prepare-backup").hidden = false;
      return;
    }
    const ready = await ensureWalletReady({ box: "backup-pin-box", inp: "backup-pin", go: "backup-pin-go" }, $("recovery-err"));
    if (!ready) return;
    const words = await ready.recoveryWords();
    showWordsList(words);
    if (wordsSaved()) showBackupLightningStep();
  } catch (e) {
    $("recovery-err").textContent = e && e.message ? e.message : t("tryAgain");
    $("recovery-err").hidden = false;
  }
}

function showBackupLightningStep() {
  const existing = (localStorage.getItem("ye-spark-lnname") || "").trim().toLowerCase();
  const suggested = existing || slugShopName(shopProfile.name);
  const inp = $("backup-ln-name");
  if (!inp.value.trim() && suggested) inp.value = suggested;
  $("backup-ln-box").hidden = false;
  $("backup-ln-err").hidden = true;
  if (existing) {
    $("backup-ln-ok").textContent = `${t("addrConfirmed")}: ${existing}@altradits.com`;
    $("backup-ln-ok").hidden = false;
    $("backup-next-actions").hidden = false;
    $("btn-backup-hide").hidden = false;
  } else {
    $("backup-ln-ok").hidden = true;
    $("backup-next-actions").hidden = true;
    $("btn-backup-hide").hidden = true;
  }
}

async function confirmBackupLightningAddress() {
  $("backup-ln-err").hidden = true;
  $("backup-ln-ok").hidden = true;
  const raw = $("backup-ln-name").value.trim().toLowerCase().replace(/@altradits\.com$/i, "").replace(/[^a-z0-9._-]/g, "");
  $("backup-ln-name").value = raw;
  if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(raw)) {
    $("backup-ln-err").textContent = t("badLnName");
    $("backup-ln-err").hidden = false;
    return;
  }
  const btn = $("btn-backup-ln-save");
  btn.disabled = true;
  btn.textContent = t("claimingAddr");
  try {
    const sp = await ensureWalletReady({ box: "backup-pin-box", inp: "backup-pin", go: "backup-pin-go" }, $("backup-ln-err"));
    if (!sp) return;
    const addr = await sp.registerLightningAddress(raw);
    const fullAddr = addr || `${raw}@altradits.com`;
    shopProfile.lightningAddress = fullAddr;
    saveShop();
    // If shop is already published, sync the newly chosen Lightning address to the directory.
    if (shopProfile.published && shopProfile.tillId && shopProfile.name) {
      try {
        const shopKey = await getShopAuthKey(sp);
        const sparkAddress = typeof sp.sparkAddress === "function" ? await sp.sparkAddress() : "";
        const catalog = buildPublishCatalog();
        const industry = window.NdalashiTeam ? window.NdalashiTeam.getConfig().industry : "retail";
        const brandName = window.NdalashiBrand ? window.NdalashiBrand.getBrand().brandName : "";
        await postApi("publish", {
          name: shopProfile.name,
          town: shopProfile.town || "",
          industry,
          brandName,
          riderFee: shopProfile.riderFee || 0,
          sparkAddress,
          lightningAddress: fullAddr,
          catalog,
        }, { "X-Ndalashi-Auth": shopKey });
      } catch { /* non-blocking directory sync */ }
    }
    $("backup-ln-ok").textContent = `${t("addrConfirmed")}: ${fullAddr}`;
    $("backup-ln-ok").hidden = false;
    $("backup-next-actions").hidden = false;
    $("btn-backup-hide").hidden = false;
    syncRoleUi();
  } catch (e) {
    $("backup-ln-err").textContent = e && e.message ? e.message : t("tryAgain");
    $("backup-ln-err").hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = t("confirmAddrBtn");
  }
}

async function hideWalletForStaff(errEl) {
  const targetErr = errEl || $("w-err");
  if (targetErr) targetErr.hidden = true;
  const lnName = (localStorage.getItem("ye-spark-lnname") || "").trim().toLowerCase()
    || String(shopProfile.lightningAddress || "").trim().toLowerCase().replace(/@altradits\.com$/i, "");
  if (!wordsSaved() || !/^[a-z0-9][a-z0-9._-]{2,29}$/.test(lnName)) {
    await openRecoveryBackup(t("needWordsAndAddr"));
    return false;
  }
  try {
    const sp = await ensureWalletReady({ box: "w-pin-box", inp: "w-pin", go: "w-pin-go" }, targetErr);
    if (!sp) return false;
    const sparkAddr = typeof sp.sparkAddress === "function" ? await sp.sparkAddress() : "";
    const ownerHash = sparkAddr ? await sha256Hex(sparkAddr) : "";
    localStorage.setItem("nd.staffMode", "1");
    localStorage.setItem("nd.staffLnName", lnName);
    if (ownerHash) localStorage.setItem("nd.ownerSparkHash", ownerHash);
    shopProfile.lightningAddress = `${lnName}@altradits.com`;
    saveShop();
    if (typeof sp.forgetWallet === "function") sp.forgetWallet();
    walletUnlocked = false;
    cachedShopKey = "";
    stopBuyerOrdersPoll();
    if (window.NdalashiTeam) window.NdalashiTeam.setActiveStaff(null);
    syncRoleUi();
    if (window.NdalashiTeam && window.NdalashiTeam.mustPickStaff()) {
      window.NdalashiTeam.openStaffPin();
    } else {
      showView("catalogue");
      $("cat-ok").textContent = t("walletHiddenOk");
      $("cat-ok").hidden = false;
    }
    return true;
  } catch (e) {
    if (targetErr) {
      targetErr.textContent = e && e.message ? e.message : t("tryAgain");
      targetErr.hidden = false;
    }
    return false;
  }
}

function openOwnerUnlock() {
  $("owner-words").value = "";
  $("owner-words").type = "password";
  $("btn-owner-words-eye").textContent = t("showBtn");
  $("owner-unlock-err").hidden = true;
  showView("owner-unlock");
  $("owner-words").focus();
}

async function unlockOwnerWallet() {
  $("owner-unlock-err").hidden = true;
  const raw = $("owner-words").value.trim();
  const btn = $("btn-owner-unlock-go");
  btn.disabled = true;
  btn.textContent = t("unlockingWallet");
  try {
    const sp = await loadSpark();
    if (typeof sp.restoreWallet !== "function") throw new Error(t("tryAgain"));
    await sp.restoreWallet(raw);
    const expectedHash = (localStorage.getItem("nd.ownerSparkHash") || "").trim();
    if (expectedHash && typeof sp.sparkAddress === "function") {
      const actualHash = await sha256Hex(await sp.sparkAddress());
      if (actualHash !== expectedHash) {
        if (typeof sp.forgetWallet === "function") sp.forgetWallet();
        throw new Error(t("wrongOwnerWords"));
      }
    }
    const savedLn = staffLnName();
    if (savedLn) localStorage.setItem("ye-spark-lnname", savedLn);
    localStorage.setItem("nd.wordsSaved", "1");
    localStorage.removeItem("nd.staffMode");
    if (window.NdalashiTeam) window.NdalashiTeam.setActiveStaff(null);
    walletUnlocked = true;
    cachedShopKey = "";
    $("owner-words").value = "";
    $("owner-words").type = "password";
    $("btn-owner-words-eye").textContent = t("showBtn");
    syncRoleUi();
    if (window.NdalashiWallet) await window.NdalashiWallet.open("history");
    else showView(activeTab);
  } catch (e) {
    $("owner-unlock-err").textContent = e && e.message ? e.message : t("tryAgain");
    $("owner-unlock-err").hidden = false;
  } finally {
    btn.disabled = false;
    btn.textContent = t("unlockWalletBtn");
  }
}

let scanTimer = null;
let scanStream = null;
function stopScan() {
  if (scanTimer) clearInterval(scanTimer);
  scanTimer = null;
  if (scanStream) { for (const tr of scanStream.getTracks()) tr.stop(); scanStream = null; }
  $("scan-video").hidden = true;
}

async function startScan() {
  try {
    const det = new window.BarcodeDetector();
    scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    const v = $("scan-video");
    v.srcObject = scanStream;
    v.hidden = false;
    await v.play().catch(() => {});
    scanTimer = setInterval(async () => {
      try {
        const codes = await det.detect(v);
        const code = codes && codes[0] ? String(codes[0].rawValue || "").trim() : "";
        if (!code) return;
        stopScan();
        const hit = StockBook.findByCode(items, code);
        if (hit) {
          addToBasket(hit.id);
        } else {
          $("item-code").value = code;
          $("items-err").textContent = t("scanUnknown");
          $("items-err").hidden = false;
          setAddFormOpen(true);
          showView("items");
          $("item-name").focus();
        }
      } catch { /* ignore transient frame decode errors */ }
    }, 450);
  } catch {
    sellErr = t("scanFail");
    renderCatalogue();
  }
}

function applyLang() {
  Till.applyBase(lang, t);
  Till.paintPressed($("lang-en"), $("lang-sw"), lang);
  $("cat-search").placeholder = t("searchItems");
  $("pos-search").placeholder = t("searchItems");
  $("btn-toggle-add").textContent = $("add-item-box").hidden ? t("newItem") : t("closeForm");
  renderPublishBar();
  renderCatalogue();
  renderItems();
  renderBasketCheckout();
  renderSales();
  refreshQuickPay();
  renderCalc();
  if (activeView === "paid") renderPaid();
  if (activeView === "wallet" && window.NdalashiWallet) window.NdalashiWallet.renderHistory();
}

function boot() {
  Till.wireLangButtons($("lang-en"), $("lang-sw"), "nd.lang", (l) => { lang = l; applyLang(); });
  Till.keepFocusedVisible();

  document.querySelectorAll("[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => showView(btn.getAttribute("data-nav")));
  });
  $("cat-search").addEventListener("input", renderCatalogue);
  $("cat-list").addEventListener("click", (e) => {
    const row = e.target.closest("[data-pos-add]");
    if (row) addToBasket(row.getAttribute("data-pos-add"));
  });
  $("pos-search").addEventListener("input", renderItems);
  $("pos-list").addEventListener("click", (e) => {
    const row = e.target.closest("[data-pos-add]");
    if (row) addToBasket(row.getAttribute("data-pos-add"));
  });

  $("btn-toggle-add").addEventListener("click", () => {
    const open = $("add-item-box").hidden;
    setAddFormOpen(open);
    if (open) $("item-name").focus();
  });
  $("btn-add-item").addEventListener("click", addItemFromForm);

  $("btn-empty-add").addEventListener("click", () => {
    setAddFormOpen(true);
    showView("items");
    $("item-name").focus();
  });
  $("btn-empty-amount").addEventListener("click", openQuickSale);
  $("btn-cat-amount").addEventListener("click", openQuickSale);
  $("btn-basket-amount").addEventListener("click", openQuickSale);
  $("btn-quick-open").addEventListener("click", openQuickSale);
  $("btn-go-pick").addEventListener("click", () => showView("catalogue"));

  $("btn-clear-basket").addEventListener("click", clearBasket);
  $("btn-pay-now").addEventListener("click", () => {
    const { lines, total } = StockBook.basketTotal(items, basket);
    if (!(total > 0)) return;
    startPayment({ kes: total, lines, basketSnapshot: { ...basket } });
  });

  $("btn-quick-back").addEventListener("click", () => showView(activeTab));
  $("quick-amount").addEventListener("input", refreshQuickPay);
  $("quick-amount").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !$("btn-quick-pay").disabled) $("btn-quick-pay").click();
  });
  $("quick-chips").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-kes]");
    if (!btn) return;
    $("quick-amount").value = btn.getAttribute("data-kes");
    hideCalcPrompt();
    refreshQuickPay();
  });
  $("calc-grid").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-calc]");
    if (!btn) return;
    pressCalcKey(btn.getAttribute("data-calc"));
  });
  $("btn-calc-use").addEventListener("click", insertCalcTotal);
  $("btn-calc-add").addEventListener("click", () => {
    if (!(calcPendingVal > 0)) return;
    const existing = kesOf($("quick-amount").value) || 0;
    $("quick-amount").value = String(existing + calcPendingVal);
    refreshQuickPay();
    resetCalc();
  });
  $("btn-calc-replace").addEventListener("click", () => {
    if (!(calcPendingVal > 0)) return;
    $("quick-amount").value = String(calcPendingVal);
    refreshQuickPay();
    resetCalc();
  });
  $("btn-calc-cancel").addEventListener("click", hideCalcPrompt);
  $("btn-quick-pay").addEventListener("click", () => {
    const kes = kesOf($("quick-amount").value);
    if (!(kes > 0)) {
      $("quick-err").textContent = t("badAmount");
      $("quick-err").hidden = false;
      return;
    }
    startPayment({ kes, lines: [{ id: "", name: t("quickSale"), qty: 1, price: kes }], basketSnapshot: null });
  });

  $("btn-pay-back").addEventListener("click", () => {
    stopPoll();
    showView(pendingOrder && !pendingOrder.basketSnapshot ? "quick" : "sell");
  });
  $("btn-pay-retry").addEventListener("click", () => {
    if (pendingOrder) startPayment(pendingOrder);
  });
  $("btn-new-sale").addEventListener("click", () => {
    lastPaid = null;
    showView("catalogue");
  });

  $("exp-csv").addEventListener("click", downloadCsv);
  $("exp-pdf").addEventListener("click", printSales);
  $("btn-backup").addEventListener("click", downloadBookBackup);
  $("btn-restore").addEventListener("click", () => $("backup-file").click());
  $("backup-file").addEventListener("change", () => {
    const f = $("backup-file").files && $("backup-file").files[0];
    if (f) restoreBookFile(f);
  });

  $("btn-open-recovery").addEventListener("click", () => openRecoveryBackup());
  $("btn-reminder-backup").addEventListener("click", () => openRecoveryBackup());
  $("btn-paid-backup").addEventListener("click", () => openRecoveryBackup());
  $("btn-stock-words").addEventListener("click", () => openRecoveryBackup());
  $("btn-backup-back").addEventListener("click", () => showView(activeTab));
  $("btn-prepare-backup").addEventListener("click", async () => {
    $("recovery-err").hidden = true;
    try {
      const sp = await loadSpark();
      const res = await sp.createWallet();
      walletUnlocked = true;
      showWordsList(res.mnemonic);
    } catch (e) {
      $("recovery-err").textContent = e && e.message ? e.message : t("tryAgain");
      $("recovery-err").hidden = false;
    }
  });
  $("btn-words-saved").addEventListener("click", () => {
    localStorage.setItem("nd.wordsSaved", "1");
    $("backup-status").textContent = t("wordsSavedOk");
    $("backup-status").hidden = false;
    renderPublishBar();
    renderSales();
    if (lastPaid) renderPaid();
    syncRoleUi();
    showBackupLightningStep();
    $("backup-ln-name").focus();
  });
  $("btn-backup-ln-save").addEventListener("click", confirmBackupLightningAddress);
  $("backup-ln-name").addEventListener("keydown", (e) => {
    if (e.key === "Enter") confirmBackupLightningAddress();
  });
  $("btn-backup-send").addEventListener("click", () => {
    if (window.NdalashiWallet) window.NdalashiWallet.open("send");
  });
  $("btn-backup-wallet").addEventListener("click", () => {
    if (window.NdalashiWallet) window.NdalashiWallet.open("history");
  });
  $("btn-backup-hide").addEventListener("click", () => hideWalletForStaff($("backup-ln-err")));
  $("btn-top-wallet").addEventListener("click", () => {
    if (isStaffMode()) openOwnerUnlock();
    else if (window.NdalashiWallet) window.NdalashiWallet.open("history");
  });
  $("btn-owner-unlock").addEventListener("click", openOwnerUnlock);
  $("btn-owner-back").addEventListener("click", () => {
    $("owner-words").value = "";
    $("owner-words").type = "password";
    showView(activeTab);
  });
  $("btn-owner-words-eye").addEventListener("click", () => {
    const inp = $("owner-words");
    const masked = inp.type === "password";
    inp.type = masked ? "text" : "password";
    $("btn-owner-words-eye").textContent = masked ? t("hideBtn") : t("showBtn");
  });
  $("btn-owner-unlock-go").addEventListener("click", unlockOwnerWallet);
  $("owner-words").addEventListener("keydown", (e) => {
    if (e.key === "Enter") unlockOwnerWallet();
  });

  $("btn-scan").addEventListener("click", startScan);
  if (typeof window.BarcodeDetector === "function" && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    $("btn-scan").hidden = false;
  }

  // Publish catalogue & incoming buyer orders
  $("pub-name").value = shopProfile.name || "";
  $("pub-town").value = shopProfile.town || "";
  $("pub-rider").value = shopProfile.riderFee ? String(shopProfile.riderFee) : "";
  $("btn-pub-toggle").addEventListener("click", () => {
    const open = $("pub-form").hidden;
    if (open) closeStockDrawers("pub");
    $("pub-form").hidden = !open;
    $("pub-err").hidden = true;
    $("pub-ok").hidden = true;
    renderPublishBar();
    if (open) $("pub-name").focus();
  });
  $("btn-pub-save").addEventListener("click", publishShopCatalogue);
  $("btn-pub-poster").addEventListener("click", printCounterQrPoster);
  $("btn-pub-off").addEventListener("click", unpublishShopCatalogue);
  $("btn-wallet-listings").addEventListener("click", loadWalletListings);
  $("btn-clear-data").addEventListener("click", () => {
    const open = $("clear-data-box").hidden;
    if (open) closeStockDrawers("clear");
    armedClearScope = "";
    $("clear-data-box").hidden = !open;
    $("clear-err").hidden = true;
    $("clear-ok").hidden = true;
    renderClearDataPanel();
  });
  $("btn-orders-seg-basket").addEventListener("click", () => {
    ordersSeg = "basket";
    renderBasketCheckout();
  });
  $("btn-orders-seg-online").addEventListener("click", () => {
    ordersSeg = "online";
    renderBasketCheckout();
  });
  $("btn-clear-close").addEventListener("click", () => {
    armedClearScope = "";
    $("clear-data-box").hidden = true;
    renderClearDataPanel();
  });
  for (const [id, scope] of [
    ["btn-clear-basket-data", "basket"],
    ["btn-clear-stock-data", "stock"],
    ["btn-clear-shop-data", "shop"],
    ["btn-clear-all-data", "all"],
  ]) {
    $(id).addEventListener("click", () => clearShopData(scope));
  }
  $("btn-pub-share").addEventListener("click", () => runShare(catalogueSharePayload(), $("pub-ok")));
  $("btn-cat-share").addEventListener("click", () => runShare(catalogueSharePayload(), $("cat-ok")));
  $("btn-orders-sync").addEventListener("click", () => syncBuyerOrders(true));
  $("btn-orders-unlock").addEventListener("click", () => syncBuyerOrders(true));
  $("paid-order-alert").addEventListener("click", () => {
    $("paid-order-alert").hidden = true;
    ordersSeg = "online";
    showView("sell");
    renderBasketCheckout();
  });
  $("btn-receipt-back").addEventListener("click", () => showView(activeTab));
  $("btn-receipt-pdf").addEventListener("click", () => {
    if (viewingReceiptOrder && window.NdalashiReceipt) {
      window.NdalashiReceipt.printReceipt(viewingReceiptOrder, "sales-print", {
        lang,
        shopName: shopProfile.name || viewingReceiptOrder.shopName || "POS",
        shopTown: shopProfile.town || viewingReceiptOrder.shopTown || "",
        shopAddress: shopProfile.lightningAddress || "",
      });
    }
  });

  // Simple Seller Wallet (isolated in ndalashi/wallet.js)
  if (window.NdalashiWallet) {
    window.NdalashiWallet.init({
      t,
      showView,
      getActiveTab: () => activeTab,
      getShop: () => shopProfile,
      isStaffMode: () => isStaffMode() || !!(window.NdalashiTeam && window.NdalashiTeam.getActiveStaff()),
      openOwnerUnlock,
      hideWalletForStaff,
      ensureWalletReady,
      ensureShopLightningAddress,
      postApi,
      renderQrInto,
      openRecoveryBackup,
      localDateTime,
      csvCell,
    });
  }

  // Suppliers & Automated Restock Purchase Orders (isolated in ndalashi/restock.js)
  if (window.NdalashiRestock) {
    const refreshItemSupSelect = () => {
      window.NdalashiRestock.populateSupplierSelect($("item-supplier"), $("item-supplier").value, $("item-restock-sup-row"));
    };
    window.NdalashiRestock.init({
      t,
      isStaffMode,
      getShop: () => shopProfile,
      getItems: () => items,
      apiFetch,
      postApi,
      getShopAuthKey,
      ensureWalletReadySilent: async () => {
        const sp = await loadSpark();
        if (!sp.hasStoredWallet()) return null;
        if (!walletUnlocked) {
          if (sp.hasPinWallet && sp.hasPinWallet()) return null;
          await sp.openStoredWallet();
          walletUnlocked = true;
        }
        return sp;
      },
      onSuppliersChanged: () => {
        refreshItemSupSelect();
        renderItems();
      },
      applyDispatchStock: async (itemId, itemName, qty) => {
        const target = items.find((x) => (itemId && x.id === itemId) || x.name.toLowerCase() === String(itemName || "").toLowerCase());
        if (!target) return { deducted: false, cascaded: false };
        items = StockBook.adjustStock(items, target.id, -Math.max(1, Math.floor(Number(qty) || 0)));
        saveItems();
        renderCatalogue();
        renderItems();
        const after = items.find((x) => x.id === target.id);
        if (window.NdalashiTeam && after) {
          window.NdalashiTeam.reportEvent({
            kind: StockBook.lowState(after) !== "ok" ? "low_stock" : "dispatch",
            itemName: after.name,
            stock: after.stock,
            reorderAt: StockBook.reorderLimit ? StockBook.reorderLimit(after) : StockBook.LOW,
            note: `-${qty} ${t("poDispatched")}`,
          });
        }
        let cascaded = false;
        if (after && StockBook.lowState(after) !== "ok" && window.NdalashiRestock) {
          const upPo = await window.NdalashiRestock.checkAutoRestock(after);
          cascaded = Boolean(upPo);
        }
        return { deducted: true, cascaded };
      },
      applyDeliveryStock: (itemId, itemName, qty) => {
        const target = items.find((x) => (itemId && x.id === itemId) || x.name.toLowerCase() === String(itemName || "").toLowerCase());
        if (target) {
          items = StockBook.adjustStock(items, target.id, qty);
          saveItems();
          renderCatalogue();
          renderItems();
          if (window.NdalashiTeam) {
            const after = items.find((x) => x.id === target.id);
            window.NdalashiTeam.reportEvent({
              kind: "stock",
              itemName: target.name,
              stock: after ? after.stock : target.stock + qty,
              reorderAt: StockBook.reorderLimit ? StockBook.reorderLimit(target) : StockBook.LOW,
              note: `+${qty} ${t("poDelivered")}`,
            });
          }
        }
      },
    });
    refreshItemSupSelect();
  }

  // Supply-Chain POS Faces: Supplier, Wholesaler, Manufacturer (ndalashi/supply.js)
  if (window.NdalashiSupply) {
    window.NdalashiSupply.init({
      t,
      isStaffMode,
      getShop: () => shopProfile,
      getItems: () => items,
      apiFetch,
      postApi,
      getShopAuthKey,
      ensureWalletReadySilent: async () => {
        const sp = await loadSpark();
        if (!sp.hasStoredWallet()) return null;
        if (!walletUnlocked) {
          if (sp.hasPinWallet && sp.hasPinWallet()) return null;
          await sp.openStoredWallet();
          walletUnlocked = true;
        }
        return sp;
      },
      updateItemBom: (finishedId, bomEntries) => {
        items = StockBook.setBom(items, finishedId, bomEntries);
        saveItems();
        renderItems();
      },
      replaceItems: (nextItems) => {
        items = StockBook.sanitize(nextItems);
        saveItems();
        renderCatalogue();
        renderItems();
        renderBasketCheckout();
      },
    });
  }

  // Service Industry POS Faces: Salon, Garage, Restaurant, Pharmacy, Field (ndalashi/service.js)
  if (window.NdalashiService) {
    window.NdalashiService.init({
      t,
      isStaffMode,
      getShop: () => shopProfile,
      getItems: () => items,
      getSales: () => sales,
      getBasketLines: () => StockBook.basketTotal(items, basket).lines,
      apiFetch,
      postApi,
      getShopAuthKey,
      ensureWalletReadySilent: async () => {
        const sp = await loadSpark();
        if (!sp.hasStoredWallet()) return null;
        if (!walletUnlocked) {
          if (sp.hasPinWallet && sp.hasPinWallet()) return null;
          await sp.openStoredWallet();
          walletUnlocked = true;
        }
        return sp;
      },
      clearBasketSilent: () => {
        basket = {};
        saveBasket();
        updateSellBadge(false);
        renderCatalogue();
        renderItems();
        renderBasketCheckout();
      },
      loadTicketToCheckout: (tkt) => {
        const snap = {};
        for (const l of (tkt.lines || [])) {
          const match = items.find((x) => (l.id && x.id === l.id) || x.name.toLowerCase() === String(l.name || "").toLowerCase());
          if (match) snap[match.id] = (snap[match.id] || 0) + l.qty;
        }
        startPayment({
          kes: tkt.totalKes,
          lines: tkt.lines || [],
          basketSnapshot: Object.keys(snap).length ? snap : null,
          serviceMeta: {
            industry: tkt.industry,
            ticketId: tkt.id,
            ref: tkt.ref,
            note: tkt.note || "",
            assignedTo: tkt.assignedTo || "",
            commissionPct: tkt.commissionPct || 0,
            commissionKes: tkt.commissionKes || 0,
          },
        });
      },
    });
  }

  // Brand HQ, Multi-Branch Provisioning, Royalties & Inter-Branch Transfers (ndalashi/brand.js)
  if (window.NdalashiBrand) {
    window.NdalashiBrand.init({
      t,
      getLang: () => lang,
      isStaffMode,
      getShop: () => shopProfile,
      getItems: () => items,
      apiFetch,
      postApi,
      getShopAuthKey,
      ensureWalletReadySilent: async () => {
        const sp = await loadSpark();
        if (!sp.hasStoredWallet()) return null;
        if (!walletUnlocked) {
          if (sp.hasPinWallet && sp.hasPinWallet()) return null;
          await sp.openStoredWallet();
          walletUnlocked = true;
        }
        return sp;
      },
      onBranchSwitched: (branch, masterCatalog) => {
        if (items.length === 0 && Array.isArray(masterCatalog) && masterCatalog.length) {
          for (const mi of masterCatalog) {
            items = StockBook.addItem(items, {
              name: mi.name,
              price: mi.price,
              stock: 0,
              code: mi.code || "",
              reorderAt: mi.reorderAt,
              reorderQty: mi.reorderQty,
            });
          }
          saveItems();
        }
        syncRoleUi();
        renderCatalogue();
        renderItems();
      },
      applyTransferDelta: (itemName, delta) => {
        const found = items.find((x) => x.name.toLowerCase() === String(itemName || "").toLowerCase());
        if (found) {
          items = StockBook.adjustStock(items, found.id, delta);
          saveItems();
          renderCatalogue();
          renderItems();
        }
      },
    });
  }

  // Team, Roles, Staff PIN switcher & Owner Dashboard (isolated in ndalashi/team.js)
  if (window.NdalashiTeam) {
    window.NdalashiTeam.init({
      t,
      getLang: () => lang,
      showView,
      firstAllowedTab,
      isStaffMode,
      openOwnerUnlock,
      getShop: () => shopProfile,
      getItems: () => items,
      getSales: () => sales,
      apiFetch,
      postApi,
      getShopAuthKey,
      ensureWalletReadySilent: async () => {
        const sp = await loadSpark();
        if (!sp.hasStoredWallet()) return null;
        if (!walletUnlocked) {
          if (sp.hasPinWallet && sp.hasPinWallet()) return null;
          await sp.openStoredWallet();
          walletUnlocked = true;
        }
        return sp;
      },
      onRoleChanged: () => {
        syncRoleUi();
        renderCatalogue();
        renderItems();
        renderBasketCheckout();
        renderSales();
      },
    });
  }

  if (shopProfile.published && shopProfile.tillId) {
    startBuyerOrdersPoll();
    syncBuyerOrders();
  }

  updateSellBadge(false);
  applyLang();
  syncRoleUi();
  if (window.NdalashiTeam && window.NdalashiTeam.mustPickStaff()) {
    window.NdalashiTeam.openStaffPin();
  } else {
    showView(firstAllowedTab());
  }
}

function ndScreenMode() {
  const w = window.innerWidth || document.documentElement.clientWidth || 0;
  document.documentElement.dataset.ndScreen = w >= 1100 ? "desktop" : w >= 760 ? "tablet" : "phone";
  const h = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  if (h > 0) document.documentElement.style.setProperty("--nd-vvh", `${Math.round(h)}px`);
}
window.addEventListener("resize", ndScreenMode);
window.addEventListener("orientationchange", ndScreenMode);
if (window.visualViewport) window.visualViewport.addEventListener("resize", ndScreenMode);
ndScreenMode();
boot();

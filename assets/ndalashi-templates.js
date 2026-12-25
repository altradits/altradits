/* Ndalashi Industry Templates & Role Permissions core.
   One shared catalog of 10 physical-goods, supply-chain, and service
   industry templates (+ Solo Service preset) so any business can start
   as a sole proprietor and scale to multi-employee, multi-branch, or
   franchise operations without forking the POS. Classic script: sets
   window.NdalashiTemplates (and works in Node vm tests). */
"use strict";
window.NdalashiTemplates = (() => {
  // Atomic POS permissions that an owner may delegate to employees.
  // Wallet sending, balance viewing, recovery words, team deletion, and
  // clearing shop data are strictly owner-only and never appear here.
  const RIGHTS = [
    { id: "sell", en: "Sell & receive", sw: "Uza na pokea" },
    { id: "stock_edit", en: "Edit stock & prices", sw: "Hariri bidhaa na bei" },
    { id: "orders_fulfil", en: "Fulfil online orders", sw: "Shughulikia maagizo" },
    { id: "restock_request", en: "Low-stock & restock", sw: "Onyo la akiba na agizo" },
    { id: "sales_view", en: "View sales & export", sw: "Tazama mauzo na hamisha" },
    { id: "shop_publish", en: "Manage shop listing", sw: "Simamia orodha ya duka" },
  ];
  const RIGHT_IDS = new Set(RIGHTS.map((r) => r.id));

  const ALL_POS_RIGHTS = ["sell", "stock_edit", "orders_fulfil", "restock_request", "sales_view", "shop_publish"];

  function role(id, en, sw, rights) {
    return { id, en, sw, rights: rights.filter((r) => RIGHT_IDS.has(r)) };
  }

  const TEMPLATES = [
    {
      id: "retail",
      sector: "physical",
      tier: 0,
      en: "General Retail / Duka",
      sw: "Duka la Rejareja",
      units: ["pc", "pack", "box"],
      defaultUnit: "pc",
      stockLabelEn: "Stock",
      stockLabelSw: "Akiba",
      defaultReorderAt: 2,
      extraFields: [
        { key: "variant", en: "Size / Variant", sw: "Ukubwa / Aina" },
      ],
      upstreamTiers: ["supplier", "wholesaler"],
      roles: [
        role("cashier", "Cashier", "Mpokea malipo", ["sell"]),
        role("stock_clerk", "Stock Clerk", "Karani wa akiba", ["stock_edit", "restock_request"]),
        role("dispatch", "Orders & Dispatch", "Maagizo na usafirishaji", ["orders_fulfil"]),
        role("manager", "Shop Manager", "Meneja wa duka", ALL_POS_RIGHTS),
      ],
    },
    {
      id: "supermarket",
      sector: "physical",
      tier: 0,
      en: "Supermarket / Mini-Mart",
      sw: "Supamaketi / Duka Kubwa",
      units: ["pc", "kg", "g", "pack"],
      defaultUnit: "pc",
      stockLabelEn: "Stock",
      stockLabelSw: "Akiba",
      defaultReorderAt: 5,
      extraFields: [
        { key: "aisle", en: "Aisle / Shelf", sw: "Njia / Rafu" },
      ],
      upstreamTiers: ["wholesaler", "supplier", "manufacturer"],
      roles: [
        role("cashier", "Cashier", "Mpokea malipo", ["sell"]),
        role("head_cashier", "Head Cashier", "Mkuu wa malipo", ["sell", "sales_view"]),
        role("receiving", "Receiving & Stock Clerk", "Karani wa upokeaji", ["stock_edit", "restock_request"]),
        role("branch_mgr", "Branch Manager", "Meneja wa tawi", ALL_POS_RIGHTS),
      ],
    },
    {
      id: "pharmacy",
      sector: "physical",
      tier: 0,
      en: "Pharmacy / Chemist",
      sw: "Duka la Dawa",
      units: ["pack", "strip", "tab", "bottle"],
      defaultUnit: "pack",
      stockLabelEn: "Stock",
      stockLabelSw: "Akiba",
      defaultReorderAt: 5,
      extraFields: [
        { key: "generic", en: "Active ingredient", sw: "Kiambato hai" },
        { key: "expiry", en: "Batch / Expiry (YYYY-MM)", sw: "Kundi / Muda wa kuisha" },
      ],
      upstreamTiers: ["supplier", "wholesaler"],
      roles: [
        role("cashier", "Cashier", "Mpokea malipo", ["sell"]),
        role("dispenser", "Dispenser", "Mtoa dawa", ["sell", "orders_fulfil"]),
        role("pharmacist", "Pharmacist", "Mfamasia", ["sell", "stock_edit", "orders_fulfil", "restock_request", "sales_view"]),
        role("procurement", "Procurement Clerk", "Ununuzi wa dawa", ["stock_edit", "restock_request"]),
      ],
    },
    {
      id: "hardware",
      sector: "physical",
      tier: 0,
      en: "Hardware / Agrovet",
      sw: "Vifaa vya Ujenzi / Agrovet",
      units: ["pc", "bag", "kg", "m", "L"],
      defaultUnit: "pc",
      stockLabelEn: "Stock",
      stockLabelSw: "Akiba",
      defaultReorderAt: 4,
      extraFields: [
        { key: "unit", en: "Unit (bag, kg, m)", sw: "Kipimo (mfuko, kg, m)" },
      ],
      upstreamTiers: ["wholesaler", "manufacturer"],
      roles: [
        role("counter", "Counter Sales", "Muuzaji wa kaunta", ["sell", "orders_fulfil"]),
        role("yard_clerk", "Yard / Store Clerk", "Karani wa ghala", ["stock_edit", "restock_request"]),
        role("dispatch", "Dispatch & Loader", "Usafirishaji", ["orders_fulfil"]),
        role("manager", "Branch Manager", "Meneja wa tawi", ALL_POS_RIGHTS),
      ],
    },
    {
      id: "restaurant",
      sector: "service",
      tier: 1,
      en: "Restaurant / QSR / Cafe",
      sw: "Mkahawa / Hoteli / Kafe",
      units: ["plate", "cup", "portion", "bottle"],
      defaultUnit: "plate",
      stockLabelEn: "Menu",
      stockLabelSw: "Menyu",
      defaultReorderAt: 5,
      extraFields: [
        { key: "station", en: "Station (Kitchen / Bar)", sw: "Sehemu (Jiko / Baa)" },
        { key: "modifiers", en: "Options / Add-ons", sw: "Chaguo / Nyongeza" },
      ],
      upstreamTiers: ["supplier", "wholesaler"],
      roles: [
        role("waiter", "Waiter / Server", "Mhudumu", ["sell", "orders_fulfil"]),
        role("kitchen", "Kitchen / Bar", "Jiko / Baa", ["orders_fulfil", "restock_request"]),
        role("cashier", "Cashier", "Mpokea malipo", ["sell", "sales_view"]),
        role("manager", "Floor Manager", "Meneja wa mkahawa", ALL_POS_RIGHTS),
      ],
    },
    {
      id: "salon",
      sector: "service",
      tier: 1,
      en: "Salon / Barbershop / Spa",
      sw: "Saluni / Kinyozi / Spa",
      units: ["service", "session", "pc"],
      defaultUnit: "service",
      stockLabelEn: "Services",
      stockLabelSw: "Huduma",
      defaultReorderAt: 2,
      extraFields: [
        { key: "duration", en: "Duration (min)", sw: "Muda (dakika)" },
        { key: "commission", en: "Staff commission (%)", sw: "Kamisheni ya mfanyakazi (%)" },
      ],
      upstreamTiers: ["supplier", "wholesaler"],
      roles: [
        role("reception", "Receptionist", "Mapokezi", ["sell", "orders_fulfil"]),
        role("stylist", "Stylist / Barber", "Mtengeneza nywele / Kinyozi", ["sell"]),
        role("supplies", "Supplies Clerk", "Karani wa vifaa", ["stock_edit", "restock_request"]),
        role("manager", "Salon Manager", "Meneja wa saluni", ALL_POS_RIGHTS),
      ],
    },
    {
      id: "garage",
      sector: "service",
      tier: 1,
      en: "Garage / Auto Spares / Workshop",
      sw: "Gereji / Vipuri / Karakana",
      units: ["job", "part", "L", "set"],
      defaultUnit: "job",
      stockLabelEn: "Jobs & Parts",
      stockLabelSw: "Kazi na Vipuri",
      defaultReorderAt: 2,
      extraFields: [
        { key: "partRef", en: "OEM / Part code", sw: "Nambari ya kipuri" },
      ],
      upstreamTiers: ["supplier", "wholesaler"],
      roles: [
        role("advisor", "Service Advisor", "Mshauri wa huduma", ["sell", "orders_fulfil"]),
        role("mechanic", "Mechanic / Technician", "Fundi", ["orders_fulfil", "restock_request"]),
        role("parts_clerk", "Parts Clerk", "Karani wa vipuri", ["stock_edit", "restock_request"]),
        role("manager", "Workshop Manager", "Meneja wa gereji", ALL_POS_RIGHTS),
      ],
    },
    {
      id: "supplier",
      sector: "supply_chain",
      tier: 1,
      en: "Supplier / Regional Distributor",
      sw: "Msambazaji wa Bidhaa",
      units: ["pack", "case", "crate", "bag"],
      defaultUnit: "case",
      stockLabelEn: "Supply Stock",
      stockLabelSw: "Akiba ya Usambazaji",
      defaultReorderAt: 10,
      extraFields: [
        { key: "packSize", en: "Units per pack/case", sw: "Idadi kwa pakiti" },
        { key: "route", en: "Delivery route / zone", sw: "Njia / Eneo la usambazaji" },
      ],
      upstreamTiers: ["wholesaler", "manufacturer"],
      roles: [
        role("route_rep", "Route Sales Rep", "Mauzo ya njia", ["sell", "orders_fulfil"]),
        role("warehouse", "Warehouse Clerk", "Karani wa ghala", ["stock_edit", "restock_request"]),
        role("dispatch", "Dispatch Lead", "Mkuu wa usafirishaji", ["orders_fulfil"]),
        role("ops_mgr", "Operations Manager", "Meneja wa uendeshaji", ALL_POS_RIGHTS),
      ],
    },
    {
      id: "wholesaler",
      sector: "supply_chain",
      tier: 2,
      en: "Wholesaler / HQ Warehouse",
      sw: "Muuzaji wa Jumla / Ghala Kuu",
      units: ["carton", "bale", "pallet", "bag"],
      defaultUnit: "carton",
      stockLabelEn: "Warehouse",
      stockLabelSw: "Ghala",
      defaultReorderAt: 20,
      extraFields: [
        { key: "moq", en: "Min order qty (MOQ)", sw: "Kiwango cha chini cha agizo" },
      ],
      upstreamTiers: ["manufacturer"],
      roles: [
        role("counter", "Wholesale Counter", "Kaunta ya jumla", ["sell", "orders_fulfil"]),
        role("controller", "Stock Controller", "Mdhibiti wa akiba", ["stock_edit", "restock_request"]),
        role("loader", "Dispatch & Loader", "Upakiaji na usafirishaji", ["orders_fulfil"]),
        role("wh_mgr", "Warehouse Manager", "Meneja wa ghala", ALL_POS_RIGHTS),
      ],
    },
    {
      id: "manufacturer",
      sector: "supply_chain",
      tier: 3,
      en: "Manufacturer / Processor",
      sw: "Mtengenezaji / Kiwanda",
      units: ["batch", "carton", "lot", "tonne"],
      defaultUnit: "carton",
      stockLabelEn: "Production",
      stockLabelSw: "Uzalishaji",
      defaultReorderAt: 25,
      extraFields: [
        { key: "batchNo", en: "Batch / Lot ref", sw: "Nambari ya uzalishaji" },
        { key: "moq", en: "Factory MOQ", sw: "Kiwango cha chini kiwandani" },
      ],
      upstreamTiers: [],
      roles: [
        role("b2b_sales", "B2B Sales Rep", "Mauzo ya B2B", ["sell", "orders_fulfil"]),
        role("storekeeper", "Raw Materials Storekeeper", "Karani wa malighafi", ["stock_edit", "restock_request"]),
        role("supervisor", "Production Supervisor", "Msimamizi wa uzalishaji", ["stock_edit", "orders_fulfil", "restock_request", "sales_view"]),
        role("plant_mgr", "Plant Manager", "Meneja wa kiwanda", ALL_POS_RIGHTS),
      ],
    },
    {
      id: "solo_service",
      sector: "service",
      tier: 0,
      en: "Solo Service / Fundi / Courier",
      sw: "Huduma Binafsi / Fundi / Mjumbe",
      units: ["job", "hour", "trip"],
      defaultUnit: "job",
      stockLabelEn: "Services",
      stockLabelSw: "Huduma",
      defaultReorderAt: 1,
      extraFields: [],
      upstreamTiers: ["retail", "supplier"],
      roles: [
        role("assistant", "Assistant", "Msaidizi", ["sell", "orders_fulfil"]),
      ],
    },
    {
      id: "ngo",
      sector: "institution",
      tier: 0,
      en: "NGO / Community Program",
      sw: "Shirika / Mpango wa Jamii",
      units: ["kit", "pack", "voucher", "unit"],
      defaultUnit: "kit",
      stockLabelEn: "Supplies",
      stockLabelSw: "Vifaa",
      defaultReorderAt: 10,
      extraFields: [
        { key: "projectCode", en: "Grant / Project code", sw: "Msimbo wa mradi" },
      ],
      upstreamTiers: ["wholesaler", "supplier", "manufacturer"],
      roles: [
        role("field_officer", "Field Officer", "Afisa wa nyanjani", ["sell", "orders_fulfil"]),
        role("storekeeper", "Storekeeper", "Karani wa ghala", ["stock_edit", "restock_request"]),
        role("auditor", "Grants & Audit Officer", "Mkaguzi wa ruzuku", ["sales_view"]),
        role("program_mgr", "Program Director", "Mkurugenzi wa mpango", ALL_POS_RIGHTS),
      ],
    },
  ];

  const BY_ID = new Map(TEMPLATES.map((tpl) => [tpl.id, tpl]));

  function templateById(id) {
    return BY_ID.get(String(id || "").trim().toLowerCase()) || BY_ID.get("retail");
  }

  function listTemplates(sector) {
    if (!sector) return TEMPLATES.slice();
    return TEMPLATES.filter((t) => t.sector === sector);
  }

  function rolesForTemplate(templateId) {
    return templateById(templateId).roles.slice();
  }

  function sanitizeRights(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const out = [];
    for (const r of raw) {
      const k = String(r || "").trim();
      if (RIGHT_IDS.has(k) && !seen.has(k)) {
        seen.add(k);
        out.push(k);
      }
    }
    return out;
  }

  function hasRight(staff, rightId) {
    // Sole proprietor / unlocked owner has every POS right.
    if (!staff) return true;
    if (staff.paused) return false;
    return Array.isArray(staff.rights) && staff.rights.includes(rightId);
  }

  function createBranchFromTemplate(opts) {
    const tpl = templateById(opts?.industry);
    return {
      brandId: String(opts?.brandId || "").trim() || `br_${Date.now().toString(36)}`,
      branchId: String(opts?.branchId || "").trim() || `loc_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      brandName: String(opts?.brandName || "").trim().slice(0, 60),
      branchName: String(opts?.branchName || "Main Branch").trim().slice(0, 60),
      industry: tpl.id,
      sector: tpl.sector,
      tier: tpl.tier,
      defaultUnit: tpl.defaultUnit,
      defaultReorderAt: tpl.defaultReorderAt,
      ownership: opts?.ownership === "franchisee" ? "franchisee" : "company",
      royaltyBps: Math.max(0, Math.min(5000, Math.floor(Number(opts?.royaltyBps) || 0))),
      allowPriceOverride: opts?.allowPriceOverride !== false,
    };
  }

  return {
    RIGHTS,
    ALL_POS_RIGHTS,
    TEMPLATES,
    templateById,
    listTemplates,
    rolesForTemplate,
    sanitizeRights,
    hasRight,
    createBranchFromTemplate,
  };
})();

// src/lib/sampleData.js
// Sample data for a fictional Norwegian logistics company, used by the seed script and the superadmin sample-data page.
// Dates are relative to today, so the data always looks current.

export const DEFAULT_COMPANY_NAME = "Nordhavn Logistikk AS (sample)";

/** ISO date n days before today. */
export function daysAgo(n) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

/** ISO date n days after today. */
export const daysAhead = (n) => daysAgo(-n);

export const USERS = [
  { key: "ingrid", username: "sample.admin", name: "Ingrid Solberg", email: "sample.admin@example.com", role: "admin" },
  { key: "kari", username: "sample.kari", name: "Kari Nordmann", email: "sample.kari@example.com", role: "user" },
  { key: "ola", username: "sample.ola", name: "Ola Hansen", email: "sample.ola@example.com", role: "user" },
  { key: "lars", username: "sample.lars", name: "Lars Berg", email: "sample.lars@example.com", role: "readonly" },
];

export const BUSINESS_UNITS = [
  { key: "warehousing", name: "Warehousing", description: "Storage, picking and cross-docking" },
  { key: "transport", name: "Transport", description: "Line haul and distribution by truck" },
  { key: "admin", name: "Sales and administration", description: "Head office functions" },
];

export const LOCATIONS = [
  { key: "oslo", name: "Oslo head office", country: "NO", bu: "admin", annualRevenue: 420e6, grossProfit: 96e6, sicCodes: [{ code: "8741", description: "Management services" }] },
  { key: "bergen", name: "Bergen warehouse", country: "NO", bu: "warehousing", annualRevenue: 260e6, grossProfit: 31.2e6, sicCodes: [{ code: "4225", description: "General warehousing and storage" }] },
  { key: "trondheim", name: "Trondheim terminal", country: "NO", bu: "transport", annualRevenue: 180e6, grossProfit: 21.6e6, sicCodes: [{ code: "4213", description: "Trucking, except local" }] },
  { key: "gothenburg", name: "Gothenburg terminal", country: "SE", bu: "transport", annualRevenue: 140e6, grossProfit: 16.8e6, sicCodes: [{ code: "4731", description: "Arrangement of transportation of freight" }] },
  { key: "hamburg", name: "Hamburg cross-dock", country: "DE", bu: "warehousing", annualRevenue: 110e6, grossProfit: 13.2e6, sicCodes: [{ code: "4225", description: "General warehousing and storage" }] },
];

export const PROJECTS = [
  { name: "New Bergen cold store", description: "Temperature-controlled extension of the Bergen warehouse, opening next year.", locations: ["bergen"] },
  { name: "ERP replacement", description: "Moving finance, orders and warehouse management to a new ERP.", locations: ["oslo", "bergen", "trondheim"] },
];

export const INSURERS = [
  { key: "if", name: "If Skadeforsikring", description: "Property and business interruption" },
  { key: "gjensidige", name: "Gjensidige", description: "Workers' compensation and cargo" },
  { key: "tryg", name: "Tryg", description: "Motor fleet" },
];

const rec = (r) => ({ targetMultiplier: 1, discountRate: 5, lifetimeYears: 1, ...r });

/** Risk scenarios. `owner`/`responsible` are user keys, `locations` location keys. */
export const SCENARIOS = [
  {
    key: "fire", exposure: "property", owner: "kari", locations: ["bergen"],
    description: "Fire in the Bergen warehouse spreads to the high-bay racking",
    causes: "Battery charging for forklifts, hot work during maintenance, electrical faults.",
    currentControl: "Sprinklers in the old hall only, annual electrical inspection, hot-work permits.", controlQuality: "fair",
    impact: "Loss of building and stock, several months without a warehouse in Western Norway.",
    lossEstimate: 45e6, netIncomeLoss: 18e6, probability: "seldom", severity: "critical",
    recommendations: [
      rec({ name: "Sprinklers in the high-bay racking", treatment: "loss_reduction", status: "assigned", responsible: "kari", targetDate: daysAhead(150),
        targetProbability: "seldom", targetSeverity: "significant", targetLoss: 9e6, targetNetIncomeLoss: 4e6, implementationCost: 3.8e6, annualOperationCost: 6e4, lifetimeYears: 20 }),
      rec({ name: "Thermal imaging of electrical boards twice a year", treatment: "loss_prevention", status: "completed", responsible: "ola",
        targetProbability: "unlikely", targetSeverity: "critical", targetLoss: 45e6, targetNetIncomeLoss: 18e6, implementationCost: 0, annualOperationCost: 4e4, lifetimeYears: 5 }),
    ],
  },
  {
    key: "bi_fire", exposure: "business_interruption", owner: "ingrid", locations: ["bergen"],
    description: "Customers move to competitors while the Bergen warehouse is out of action",
    causes: "Any major damage at the Bergen warehouse.",
    currentControl: "No alternative warehouse agreed.", controlQuality: "poor",
    impact: "Lost contracts with the two largest grocery customers.",
    lossEstimate: 0, netIncomeLoss: 30e6, probability: "seldom", severity: "critical",
    recommendations: [
      rec({ name: "Standby agreement for temporary warehouse space", treatment: "duplication", status: "assigned", responsible: "ingrid", targetDate: daysAhead(60),
        targetProbability: "seldom", targetSeverity: "significant", targetLoss: 0, targetNetIncomeLoss: 8e6, implementationCost: 1.5e5, annualOperationCost: 2.4e5, lifetimeYears: 3 }),
    ],
  },
  {
    key: "ransomware", exposure: "it_electronic", owner: "ola", locations: ["oslo"],
    description: "Ransomware encrypts the warehouse management system and ERP",
    causes: "Phishing, unpatched remote access, compromised supplier accounts.",
    currentControl: "MFA on email, nightly backups on the same network.", controlQuality: "fair",
    impact: "No picking or invoicing for one to three weeks.",
    lossEstimate: 3e6, netIncomeLoss: 8e6, probability: "occasional", severity: "significant",
    recommendations: [
      rec({ name: "Offline backups with monthly restore tests", treatment: "loss_reduction", status: "completed", responsible: "ola",
        targetProbability: "occasional", targetSeverity: "marginal", targetLoss: 8e5, targetNetIncomeLoss: 1.5e6, implementationCost: 4e5, annualOperationCost: 1e5, lifetimeYears: 5 }),
      rec({ name: "Endpoint detection and response on all PCs and servers", treatment: "loss_prevention", status: "assigned", responsible: "ola", targetDate: daysAhead(90),
        targetProbability: "remote", targetSeverity: "significant", targetLoss: 3e6, targetNetIncomeLoss: 8e6, implementationCost: 2.5e5, annualOperationCost: 3.6e5, lifetimeYears: 3 }),
      rec({ name: "Cyber insurance", treatment: "insurance", status: "assigned", responsible: "ingrid", targetDate: daysAhead(30),
        targetProbability: "occasional", targetSeverity: "marginal", targetLoss: 5e5, targetNetIncomeLoss: 1e6, implementationCost: 0, annualOperationCost: 2.8e5, lifetimeYears: 1 }),
    ],
  },
  {
    key: "forklift", exposure: "health_safety", owner: "kari", locations: ["bergen", "trondheim"],
    description: "Forklift hits a pedestrian in the terminal",
    causes: "Shared walkways, reversing in narrow aisles, time pressure at peak hours.",
    currentControl: "Painted walkways, high-visibility vests.", controlQuality: "poor",
    impact: "Serious injury, sick leave and investigation by the Labour Inspection Authority.",
    lossEstimate: 1.5e6, netIncomeLoss: 5e5, probability: "remote", severity: "significant",
    recommendations: [
      rec({ name: "Physical barriers between walkways and traffic lanes", treatment: "separation", status: "completed", responsible: "kari",
        targetProbability: "seldom", targetSeverity: "significant", targetLoss: 1.5e6, targetNetIncomeLoss: 5e5, implementationCost: 3e5, lifetimeYears: 10 }),
      rec({ name: "Proximity warning sensors on forklifts", treatment: "loss_prevention", status: "assigned", responsible: "kari", targetDate: daysAhead(200),
        targetProbability: "seldom", targetSeverity: "marginal", targetLoss: 4e5, targetNetIncomeLoss: 1e5, implementationCost: 6e5, annualOperationCost: 3e4, lifetimeYears: 8 }),
    ],
  },
  {
    key: "truck", exposure: "fleet_marine", owner: "ola", locations: ["trondheim"],
    description: "Truck carrying dangerous goods crashes on the E6",
    causes: "Winter roads, driver fatigue, vehicle defects.",
    currentControl: "ADR-certified drivers, winter tyres, annual vehicle checks.", controlQuality: "good",
    impact: "Vehicle loss, clean-up, third-party claims and road closure.",
    lossEstimate: 12e6, netIncomeLoss: 3e6, probability: "seldom", severity: "critical",
    recommendations: [
      rec({ name: "Winter driving course for all drivers", treatment: "loss_prevention", status: "assigned", responsible: "ola", targetDate: daysAhead(45),
        targetProbability: "unlikely", targetSeverity: "critical", targetLoss: 12e6, targetNetIncomeLoss: 3e6, implementationCost: 1.8e5, annualOperationCost: 6e4, lifetimeYears: 4 }),
    ],
  },
  {
    key: "fx", exposure: "financial", owner: "ingrid", locations: ["hamburg"], potentialEffect: "speculative",
    description: "NOK/EUR swings change the cost of the Hamburg operation",
    causes: "Costs in EUR, income mainly in NOK.",
    currentControl: "None.", controlQuality: "none",
    impact: "Higher or lower costs from month to month.",
    lossEstimate: 6e4, netIncomeLoss: 0, probability: "often", severity: "negligible",
    recommendations: [
      rec({ name: "Hedge 12 months of EUR costs", treatment: "contractual_transfer", status: "waived", responsible: "ingrid",
        targetProbability: "occasional", targetSeverity: "negligible", targetLoss: 2e4, implementationCost: 0, annualOperationCost: 4e4, lifetimeYears: 1 }),
    ],
  },
  {
    key: "supplier", exposure: "supply_chain", owner: "kari", locations: [],
    description: "Key supplier of pallets and packaging goes bankrupt",
    causes: "One supplier delivers 80% of pallets and stretch film.",
    currentControl: "Two weeks of stock.", controlQuality: "fair",
    impact: "Picking slows down after two weeks, overtime and rush purchases.",
    lossEstimate: 2.5e6, netIncomeLoss: 4e6, probability: "seldom", severity: "significant",
    recommendations: [
      rec({ name: "Approve a second supplier", treatment: "duplication", status: "assigned", responsible: "kari", targetDate: daysAhead(120),
        targetProbability: "unlikely", targetSeverity: "significant", targetLoss: 2.5e6, targetNetIncomeLoss: 4e6, implementationCost: 5e4, annualOperationCost: 1.2e5, lifetimeYears: 3 }),
    ],
  },
  {
    key: "flood", exposure: "natural_disaster", owner: "ola", locations: ["hamburg"],
    description: "Storm surge floods the Hamburg cross-dock",
    causes: "The building is near the Elbe, below the 100-year flood level.",
    currentControl: "Sandbags on site.", controlQuality: "poor",
    impact: "Water damage to stock and equipment, one to two weeks of downtime.",
    lossEstimate: 6e6, netIncomeLoss: 2e6, probability: "seldom", severity: "significant",
    recommendations: [
      rec({ name: "Removable flood barriers at the loading doors", treatment: "loss_reduction", status: "waived", responsible: "ola",
        targetProbability: "seldom", targetSeverity: "marginal", targetLoss: 1.5e6, targetNetIncomeLoss: 5e5, implementationCost: 2.2e6, annualOperationCost: 2e4, lifetimeYears: 15 }),
    ],
  },
  {
    key: "gdpr", exposure: "compliance", owner: "ingrid", locations: ["oslo"],
    description: "Customer data leaks from the tracking portal",
    causes: "Weak access control in the customer portal, test data with real addresses.",
    currentControl: "Annual review of user access.", controlQuality: "fair",
    impact: "Fine from the Data Protection Authority and notification of customers.",
    lossEstimate: 4e5, netIncomeLoss: 6e5, probability: "occasional", severity: "marginal",
    recommendations: [
      rec({ name: "Penetration test of the customer portal", treatment: "loss_prevention", status: "completed", responsible: "ola",
        targetProbability: "remote", targetSeverity: "marginal", targetLoss: 4e5, targetNetIncomeLoss: 6e5, implementationCost: 1.2e5, lifetimeYears: 2 }),
    ],
  },
  {
    key: "theft", exposure: "criminal", owner: "kari", locations: ["gothenburg"],
    description: "Theft of high-value electronics from the Gothenburg terminal",
    causes: "Open yard at night, trailers parked outside the fence.",
    currentControl: "Night guard round twice a night.", controlQuality: "fair",
    impact: "Lost goods, deductibles and unhappy customers.",
    lossEstimate: 3e5, netIncomeLoss: 0, probability: "occasional", severity: "marginal",
    recommendations: [
      rec({ name: "Camera surveillance and access control on the yard", treatment: "loss_prevention", status: "assigned", responsible: "kari", targetDate: daysAhead(75),
        targetProbability: "remote", targetSeverity: "marginal", targetLoss: 3e5, implementationCost: 4.5e5, annualOperationCost: 5e4, lifetimeYears: 8 }),
    ],
  },
  {
    key: "planner", exposure: "personnel", owner: "ingrid", locations: ["oslo"],
    description: "The only transport planner for Northern Norway leaves",
    causes: "Knowledge held by one person, no documented routines.",
    currentControl: "None.", controlQuality: "none",
    impact: "Poor route planning and late deliveries for several months.",
    lossEstimate: 0, netIncomeLoss: 8e5, probability: "occasional", severity: "marginal",
    recommendations: [
      rec({ name: "Cross-train a second planner and document routes", treatment: "duplication", status: "completed", responsible: "ingrid",
        targetProbability: "occasional", targetSeverity: "negligible", targetLoss: 0, targetNetIncomeLoss: 1e5, implementationCost: 8e4, lifetimeYears: 3 }),
    ],
  },
  {
    key: "reputation", exposure: "reputation_brand", owner: "ingrid", locations: [],
    description: "National press covers breaches of drivers' working hours",
    causes: "Subcontractors pushing drivers to meet delivery windows.",
    currentControl: "Contract clauses with subcontractors.", controlQuality: "poor",
    impact: "Lost tenders with public customers.",
    lossEstimate: 0, netIncomeLoss: 15e6, probability: "unlikely", severity: "critical",
    recommendations: [
      rec({ name: "Monthly checks of tachograph data from subcontractors", treatment: "loss_prevention", status: "assigned", responsible: "ola", targetDate: daysAhead(100),
        targetProbability: "unlikely", targetSeverity: "significant", targetLoss: 0, targetNetIncomeLoss: 5e6, implementationCost: 6e4, annualOperationCost: 9e4, lifetimeYears: 3 }),
    ],
  },
  {
    key: "diesel", exposure: "environmental", owner: "ola", locations: ["trondheim"],
    description: "Diesel leaks from the fuel tank at the Trondheim terminal",
    causes: "Old single-walled tank, overfilling.",
    currentControl: "Visual check every week.", controlQuality: "fair",
    impact: "Soil clean-up and a fine.",
    lossEstimate: 1.2e6, netIncomeLoss: 0, probability: "seldom", severity: "marginal",
    recommendations: [
      rec({ name: "Replace with a double-walled tank with overfill alarm", treatment: "loss_prevention", status: "completed", responsible: "ola",
        targetProbability: "unlikely", targetSeverity: "marginal", targetLoss: 1.2e6, implementationCost: 2.8e5, lifetimeYears: 20 }),
    ],
  },
  {
    key: "erp", exposure: "project", owner: "ingrid", locations: ["oslo", "bergen", "trondheim"],
    description: "The ERP replacement is delayed by a year",
    causes: "Underestimated data migration, key users busy with daily work.",
    currentControl: "Steering group meets monthly.", controlQuality: "good",
    impact: "Double licence costs and consultants for another year.",
    lossEstimate: 5e6, netIncomeLoss: 0, probability: "seldom", severity: "significant",
    recommendations: [
      rec({ name: "Phased rollout, starting with Trondheim", treatment: "loss_reduction", status: "assigned", responsible: "ingrid", targetDate: daysAhead(180),
        targetProbability: "seldom", targetSeverity: "marginal", targetLoss: 1.5e6, implementationCost: 3e5, lifetimeYears: 1 }),
    ],
  },
];

/** Incidents. `ago` = days since it happened, `reportedAfter` = days until reported. */
export const INCIDENTS = [
  { ago: 1700, reportedAfter: 1, type: "claim", status: "closed", exposure: "natural_disaster", scenario: "flood", locations: ["hamburg"], owner: "ola", reference: "IF-DE-2112",
    description: "Roof over the loading area partly collapsed under snow", consequence: "Damaged racking and two weeks of reduced capacity.", paidLoss: 2.4e6, insurer: "if", retainedLoss: 2.5e5 },
  { ago: 1400, reportedAfter: 1, type: "claim", status: "closed", exposure: "property", scenario: "fire", locations: ["bergen"], owner: "kari", reference: "IF-22-8812",
    description: "Electrical fire in the forklift charging room", causes: "Worn charging cable.", consequence: "Smoke damage to stock in the nearest aisles.", paidLoss: 1.8e6, insurer: "if", retainedLoss: 2.5e5, controlQuality: "fair" },
  { ago: 1250, reportedAfter: 0, type: "near_miss", exposure: "health_safety", scenario: "forklift", locations: ["bergen"], owner: "kari",
    description: "Forklift reversed into the walkway, no one was hurt", causes: "Mirror missing on the forklift." },
  { ago: 1100, reportedAfter: 2, type: "claim", status: "closed", exposure: "it_electronic", scenario: "ransomware", locations: ["oslo"], owner: "ola",
    description: "Phishing e-mail locked six laptops in the sales team", consequence: "Two days of lost work and an external IT consultant.", paidLoss: 3.2e5 },
  { ago: 1000, reportedAfter: 1, type: "claim", status: "closed", exposure: "fleet_marine", scenario: "truck", locations: ["trondheim"], owner: "ola", reference: "TRYG-4471",
    description: "Truck rear-ended a car on an icy road near Støren", paidLoss: 6.5e5, insurer: "tryg", retainedLoss: 1e5 },
  { ago: 900, reportedAfter: 5, type: "success", exposure: "financial", scenario: "fx", locations: ["hamburg"], owner: "ingrid",
    description: "EUR weakened before the new forklifts for Hamburg were paid", gain: 4.5e5 },
  { ago: 820, reportedAfter: 1, type: "claim", status: "closed", exposure: "criminal", scenario: "theft", locations: ["gothenburg"], owner: "kari", reference: "GJ-SE-0932",
    description: "Pallet of mobile phones stolen from a trailer outside the fence", paidLoss: 2.8e5, insurer: "gjensidige", retainedLoss: 5e4 },
  { ago: 700, reportedAfter: 2, type: "claim", status: "closed", exposure: "natural_disaster", scenario: "flood", locations: ["hamburg"], owner: "ola", reference: "IF-DE-3307",
    description: "Heavy rain flooded the loading area", paidLoss: 9e5, insurer: "if", retainedLoss: 2.5e5 },
  { ago: 600, reportedAfter: 0, type: "near_miss", exposure: "environmental", scenario: "diesel", locations: ["trondheim"], owner: "ola",
    description: "Diesel tank overfilled, the spill stayed on the concrete pad" },
  { ago: 520, reportedAfter: 1, type: "claim", status: "closed", exposure: "health_safety", scenario: "forklift", locations: ["trondheim"], owner: "kari", reference: "GJ-2025-0412",
    description: "Worker's foot injured by a pallet jack", paidLoss: 2e5, insurer: "gjensidige", retainedLoss: 5e4 },
  { ago: 400, reportedAfter: 3, type: "claim", status: "closed", exposure: "supply_chain", scenario: "supplier", locations: [], owner: "kari",
    description: "Packaging supplier delivered late, picking line stopped for two days", paidLoss: 4.2e5 },
  { ago: 300, reportedAfter: 0, type: "near_miss", exposure: "it_electronic", scenario: "ransomware", locations: ["oslo"], owner: "ola",
    description: "Login from abroad to the finance system blocked by MFA" },
  { ago: 200, reportedAfter: 1, type: "claim", status: "open", exposure: "property", scenario: "fire", locations: ["bergen"], owner: "kari", reference: "IF-26-1190",
    description: "Truck hit a sprinkler head, water damage in two aisles", paidLoss: 3.8e5, lossReserves: 1.2e5, insurer: "if", retainedLoss: 2.5e5 },
  { ago: 150, reportedAfter: 4, type: "success", exposure: "financial", scenario: null, locations: ["oslo"], owner: "ingrid",
    description: "Audit found duplicate supplier invoices, money refunded", gain: 1.8e5 },
  { ago: 90, reportedAfter: 1, type: "claim", status: "open", exposure: "fleet_marine", scenario: "truck", locations: ["trondheim"], owner: "ola",
    description: "Minor collision in the terminal yard", paidLoss: 4.5e4, lossReserves: 3e4 },
  { ago: 40, reportedAfter: 0, type: "near_miss", exposure: "property", scenario: "fire", locations: ["bergen"], owner: "kari",
    description: "Overheated charger found in the battery room" },
  { ago: 20, reportedAfter: 1, type: "claim", status: "open", exposure: "criminal", scenario: "theft", locations: ["gothenburg"], owner: "kari",
    description: "Diesel stolen from trucks parked overnight", lossReserves: 7.5e4 },
];

export const DEDUCTIBLES = [50_000, 100_000, 250_000, 500_000, 1_000_000];

/** Ten years of loss factors ending this year, with development factors for recent years. */
export function lossFactors(thisYear = new Date().getUTCFullYear()) {
  return Array.from({ length: 10 }, (_, i) => {
    const year = thisYear - 9 + i;
    const age = thisYear - year;
    const developmentFactors =
      age === 0 ? { property: 1.5, health_safety: 1.4, fleet_marine: 1.3, criminal: 1.2, natural_disaster: 1.3 }
      : age === 1 ? { property: 1.15, health_safety: 1.15, fleet_marine: 1.1, natural_disaster: 1.1 }
      : age === 2 ? { health_safety: 1.05 }
      : {};
    return {
      year,
      trendFactor: Math.round((1 + age * 0.035) * 1000) / 1000,
      weight: age <= 2 ? 0.2 : 0.4 / 7,
      developmentFactors,
    };
  });
}

/** Business impact analyses. `createScenario` makes a risk scenario from the analysis. */
export const BIAS = [
  {
    owner: "kari", locations: ["bergen"], description: "Fire closes the Bergen warehouse",
    factors: [
      { name: "Warehouse closed", beginMonth: 0, endMonth: 1, reducedLevel: 100, extraCost: 0 },
      { name: "Temporary warehouse, reduced capacity", beginMonth: 1, endMonth: 6, reducedLevel: 45, extraCost: 2.4e6 },
      { name: "Customers lost to competitors", beginMonth: 6, endMonth: 12, reducedLevel: 15, extraCost: 0 },
    ],
  },
  {
    owner: "ola", locations: ["bergen", "trondheim", "gothenburg"], description: "Cyber attack stops the warehouse management system",
    createScenario: true,
    factors: [
      { name: "No picking or shipping", beginMonth: 0, endMonth: 1, reducedLevel: 60, extraCost: 8e5 },
      { name: "Manual routines while systems are rebuilt", beginMonth: 1, endMonth: 2, reducedLevel: 20, extraCost: 3e5 },
    ],
  },
  {
    owner: "ola", locations: ["hamburg"], description: "Storm surge floods the Hamburg cross-dock",
    factors: [
      { name: "Clean-up and drying", beginMonth: 0, endMonth: 1, reducedLevel: 80, extraCost: 4e5 },
      { name: "Partly back in operation", beginMonth: 1, endMonth: 3, reducedLevel: 30, extraCost: 1e5 },
    ],
  },
];

/** Correlations between scenarios (by key). */
export const CORRELATIONS = [
  { name: "Fire leads to lost customers", a: "fire", b: "bi_fire", aToB: 0.8, bToA: 0, description: "A large fire almost always means a long interruption." },
  { name: "Ransomware exposes customer data", a: "ransomware", b: "gdpr", aToB: 0.4, bToA: 0, description: "Attackers often copy data before encrypting it." },
  { name: "Flooding disrupts suppliers", a: "flood", b: "supplier", aToB: 0.2, bToA: 0, description: "Regional storms also hit our suppliers' deliveries." },
  { name: "Accident with dangerous goods hits the press", a: "truck", b: "reputation", aToB: 0.3, bToA: 0, description: "" },
];

export const REPORTS = [
  { title: `Risk Management Report ${new Date().getUTCFullYear()}`, subtitle: "Annual report to the board", template: "risk_management_report" },
  { title: "Business Continuity Plan", subtitle: "Bergen warehouse", template: "business_continuity_plan" },
  { title: "Risk Catalog", subtitle: "All risk scenarios", template: "risk_catalog" },
];

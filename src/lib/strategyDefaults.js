// src/lib/strategyDefaults.js
// Default Strategy settings, taken from the old TERM app (term.swissnor.com).
// Every company gets a copy of these the first time its Strategy page is opened.

export const RISK_LEVELS = [
  { key: "none", label: "No risk", color: "#22c55e", description: "No measurable exposure. No action needed." },
  { key: "very_low", label: "Very low risk", color: "#84cc16", description: "Exposure is negligible. Accept and monitor through normal routines." },
  { key: "low", label: "Low risk", color: "#a3e635", description: "Exposure is acceptable. Keep existing controls in place." },
  { key: "medium_low", label: "Medium-Low risk", color: "#facc15", description: "Exposure at the edge of what the company accepts. Review controls periodically." },
  { key: "medium", label: "Medium risk", color: "#fb923c", description: "Exposure above appetite. Treatment should be planned and assigned an owner." },
  { key: "medium_high", label: "Medium-High risk", color: "#f97316", description: "Significant exposure. Treatment needs priority and management follow-up." },
  { key: "high", label: "High risk", color: "#ef4444", description: "Unacceptable exposure. Immediate treatment and management attention required." },
];

// Rows of the matrix, from most to least likely
export const PROBABILITIES = [
  { key: "frequent", label: "Frequent" },
  { key: "often", label: "Often" },
  { key: "occasional", label: "Occasional" },
  { key: "remote", label: "Remote" },
  { key: "seldom", label: "Seldom" },
  { key: "unlikely", label: "Unlikely" },
];

// Columns of the matrix, from least to most severe
export const SEVERITIES = [
  { key: "negligible", label: "Negligible" },
  { key: "marginal", label: "Marginal" },
  { key: "significant", label: "Significant" },
  { key: "critical", label: "Critical" },
];

// MATRIX[probabilityIndex][severityIndex] = risk level key
export const MATRIX = [
  ["medium_high", "high", "high", "high"],
  ["medium", "medium_high", "high", "high"],
  ["medium_low", "medium", "medium_high", "high"],
  ["low", "medium_low", "medium", "medium_high"],
  ["very_low", "low", "medium_low", "medium"],
  ["none", "very_low", "low", "medium_low"],
];

export const TOLERANCE_LEVEL = "medium_low";

const fin = (word, impact) => [
  `Smaller ${word}. Minor financial impact of < 2% total turnover.`,
  `Marginal ${word}. Minor financial impact of < 5% total turnover.`,
  `Significant ${word}. Financial impact of < 25% total turnover.`,
  `Critical ${word}. Major financial impact of ${impact} total turnover.`,
];

// Severity definitions per risk exposure: [negligible, marginal, significant, critical]
export const EXPOSURES = [
  ["business_interruption", "Business interruption and net income exposure", [
    "Business interruption less than a day",
    "Business interruption less than a week",
    "Business interruption less than a month",
    "Business interruption less than six months",
  ]],
  ["compliance", "Compliance, regulatory and legal exposure", [
    "Minor compliance deficiencies",
    "Some compliance and regulatory deficiencies",
    "Some compliance and regulatory deficiencies. Legal deficiencies.",
    "Major compliance and regulatory deficiencies. Legal deficiencies leading to trials.",
  ]],
  ["governance", "Corporate governance and ethics exposure", fin("corporate governance and ethics risk exposure", "60-80%")],
  ["credit", "Credit exposure", fin("credit loss exposure", "60-80%")],
  ["criminal", "Criminal exposure", [
    "Smaller loss due to theft or embezzlement",
    "Marginal loss due to theft or embezzlement",
    "Significant loss due to theft, fraud or embezzlement",
    "Critical loss due to theft, fraud or embezzlement",
  ]],
  ["emerging", "Emerging risk exposure", fin("emerging risk exposure", "60-80%")],
  ["environmental", "Environmental liability exposure", [
    "Minor smoke release. Harmless to waste water.",
    "Small amount of release of toxic gases. Polluted waste water release.",
    "Small amount of release of toxic gases. Pollution of ground water.",
    "Major release (radius of 20 km) of smoke and toxic gases. Pollution of ground water.",
  ]],
  ["financial", "Financial exposure", [
    "Smaller changes of interest rates, foreign exchange rates, commodity prices and stock markets. Minor financial impact of < 2% total turnover.",
    "Marginal changes of interest rates, foreign exchange rates, commodity prices and stock markets. Financial impact of < 5% total turnover.",
    "Significant changes of interest rates, foreign exchange rates, commodity prices and stock markets. Financial impact of < 25% total turnover.",
    "Critical changes of interest rates, foreign exchange rates, commodity prices and stock markets. Major financial impact of 60-80% total turnover.",
  ]],
  ["fleet_marine", "Fleet operation and marine exposure", [
    "Minor vehicle or cargo loss",
    "Marginal vehicle or cargo loss",
    "Significant vehicle or cargo loss",
    "Critical vehicle or cargo loss",
  ]],
  ["general_liability", "General liability exposure", [
    "Small liability claim against the company",
    "Marginal liability claim against the company",
    "Significant liability claim against the company inducing significant lawyer expenses and settlement payment",
    "Critical liability claim against the company inducing significant lawyer expenses and settlement payment",
  ]],
  ["health_safety", "Health and safety exposure", [
    "Small bodily injuries",
    "Medium bodily injuries and no permanent disability",
    "Bodily injuries with permanent 20% disability",
    "Bodily injuries with permanent 50% disability",
  ]],
  ["it_electronic", "IT and Electronic exposure", [
    "Small IT system damages",
    "Moderate IT system damages",
    "Critical IT system damages leading to business interruption",
    "Significant IT system damages leading to major business interruption",
  ]],
  ["intellectual_property", "Intellectual property exposure", [
    "Minor infringement with amicable settlement",
    "Infringement leading to smaller settlement payment",
    "Infringement leading to significant lawyer expenses and settlement payment",
    "Infringement leading to major lawyer expenses and settlement payment and withdrawal of production",
  ]],
  ["machinery_boiler", "Machinery and boiler exposure", [
    "Small machinery damages",
    "Moderate machinery damages",
    "Important machinery damages",
    "Major machinery damages",
  ]],
  ["marketing_product", "Marketing and product management exposure", [
    "Negligible exposure to unsuccessful product and marketing success. Low entry and exit barriers.",
    "Marginal exposure to unsuccessful product and marketing success. Low entry barriers.",
    "Significant exposure to unsuccessful product and marketing success. High entry - low exit barriers.",
    "Critical exposure to unsuccessful product and marketing success. High entry and exit barriers.",
  ]],
  ["natural_disaster", "Natural disaster exposure", [
    "Small building or system damages",
    "Moderate building or system damages",
    "Important building or system damages",
    "Major building or system damages",
  ]],
  ["personnel", "Personnel and human capital exposure", [
    "Negligible loss of work force",
    "Marginal loss of work force",
    "Significant loss of work force. Increasing personnel turn-over.",
    "Critical loss of key personnel.",
  ]],
  ["product_liability", "Product liability exposure", [
    "Minor product deficiency.",
    "Marginal deficiency in product. Some received complaints.",
    "Significant product deficiency. Many received complaints and replacements necessary.",
    "Critical product deficiency. Major product recall.",
  ]],
  ["production_rnd", "Production, technological and R&D exposure", [
    "New technology could partly replace existing technology in near future",
    "New technology becomes an important enhancement to existing technology",
    "New technology becomes the dominant technology and makes the other partly obsolete",
    "New technology becomes the dominant technology and makes the other highly obsolete",
  ]],
  ["project", "Project risk exposure", fin("project risk exposure", "60-80%")],
  ["property", "Property exposure", [
    "Small building or system damages",
    "Moderate building or system damages",
    "Important building, system or infrastructure damages",
    "Critical building, system or infrastructure damages",
  ]],
  ["reputation_brand", "Reputational and brand exposure", [
    "Minor confidence crisis with customers. Some reclamations from customers.",
    "Confidence crisis with important customers. Reclamations from clients.",
    "Negative press releases. Confidence crisis with important customers and loss of some customers. Several reclamations from clients.",
    "Several negative press releases. Large confidence crisis with important customers and loss of important customers.",
  ]],
  ["social_political", "Social, economic and political exposure", [
    "Small business impact.",
    "Marginal business impact.",
    "Significant business impact.",
    "Critical business impact.",
  ]],
  ["supply_chain", "Supply chain exposure", fin("supply chain risk exposure", "60-80%")],
].map(([key, name, definitions]) => ({ key, name, definitions }));

// Quality of control, from weakest to strongest
export const CONTROL_QUALITIES = [
  { key: "none", label: "None", description: "No controls in place for this risk." },
  { key: "weak", label: "Weak", description: "Controls exist on paper but are rarely followed or tested." },
  { key: "fair", label: "Fair", description: "Controls are partly implemented and followed with some gaps." },
  { key: "good", label: "Good", description: "Controls are implemented, followed and reviewed regularly." },
  { key: "excellent", label: "Excellent", description: "Controls are fully implemented, tested and continuously improved." },
];

export function strategyDefaults() {
  // structuredClone so callers can mutate the result safely
  return structuredClone({
    riskLevels: RISK_LEVELS,
    probabilities: PROBABILITIES,
    severities: SEVERITIES,
    matrix: MATRIX,
    toleranceLevel: TOLERANCE_LEVEL,
    exposures: EXPOSURES,
    controlQualities: CONTROL_QUALITIES,
  });
}

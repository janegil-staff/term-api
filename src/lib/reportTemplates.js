// src/lib/reportTemplates.js
// Report templates: an ordered list of blocks. Chapters are numbered automatically from their level.
// Live blocks (risk matrix, catalog, charts, tables) are filled with the company's data when the report is shown.

export const BLOCK_TYPES = [
  "chapter", // heading; level 1–3
  "text", // plain text; blank lines split paragraphs, lines starting with "- " become bullets
  "riskMatrix",
  "riskCatalog", // table of risk scenarios
  "recommendations", // table of recommendations
  "incidents", // table of incidents
  "bia", // table of business impact analyses
  "chart", // options.chart: recommendationsNpv | lossForecast | lossHistory | scenariosByExposure
];

export const CHARTS = ["recommendationsNpv", "lossForecast", "lossHistory", "scenariosByExposure"];

const h = (level, title) => ({ type: "chapter", level, title });
const t = (text) => ({ type: "text", text });
const live = (type, options = {}) => ({ type, options });

const riskManagementReport = [
  h(1, "Enterprise Risk Management Policy Statement"),
  h(2, "Purpose of policy"),
  t("This policy sets out how the company identifies, assesses, treats and monitors hazard and business risks across the organisation, and makes sure risk management supports the company's objectives."),
  h(2, "Introduction"),
  t("Risk management is part of good governance. It improves decisions, protects value and makes the company more resilient. Management is committed to good risk management practice at all locations."),
  h(2, "Enterprise risk management procedure"),
  t("The objectives are achieved by:\n- clear roles, responsibilities and reporting lines for risk management\n- risk management built into decision making, business planning and performance management\n- continuous monitoring of the risk management programme\n- regular workshops and training"),
  h(2, "Policy objectives"),
  t("- More confident decision making and planning\n- Better identification of opportunities and threats\n- Proactive treatment of risks\n- Lower losses and cost of risk, including insurance\n- Better compliance with laws and regulations"),
  { ...h(1, "Risk Management Department Structure"), pageBreakBefore: true },
  t("Describe who owns risk management, the risk committee, risk owners and how risks are reported to management and the board."),
  { ...h(1, "Risk strategy"), pageBreakBefore: true },
  h(2, "Risk appetite and tolerance"),
  t("The risk matrix below shows how probability and severity combine into risk levels, and the highest risk level the company accepts."),
  live("riskMatrix"),
  { ...h(1, "Risk assessment"), pageBreakBefore: true },
  h(2, "Risk catalog"),
  live("riskCatalog"),
  h(2, "Risk exposure overview"),
  live("chart", { chart: "scenariosByExposure" }),
  { ...h(1, "Risk Treatment Activities"), pageBreakBefore: true },
  h(2, "Risk treatment requirements and control mechanisms"),
  t("Describe the controls in place and how their quality is assessed."),
  h(2, "Risk treatment recommendation list"),
  live("chart", { chart: "recommendationsNpv" }),
  live("recommendations", { status: "all" }),
  { ...h(1, "Communication of risk"), pageBreakBefore: true },
  t("Describe how risks and incidents are reported, to whom and how often."),
  h(1, "Business Continuity Management"),
  live("bia"),
  { ...h(1, "Losses and forecasts"), pageBreakBefore: true },
  h(2, "Loss history"),
  live("chart", { chart: "lossHistory" }),
  h(2, "Loss forecast"),
  live("chart", { chart: "lossForecast" }),
  h(2, "Incidents"),
  live("incidents", { type: "all" }),
  { ...h(1, "Insurance and risk transfer financing"), pageBreakBefore: true },
  t("Describe the insurance programme, deductibles and other ways risk is transferred."),
  h(1, "Allocation of cost of risk"),
  t("Describe how the cost of risk (retained losses, premiums, administration) is allocated to business units."),
  h(1, "Monitoring and benchmarking of risks"),
  t("Describe key risk indicators and how the company compares with others."),
  h(1, "Risk management training topics and priorities"),
  t("List planned training and awareness activities."),
  h(1, "Risk activities and risk priorities for the coming year"),
  t("List the main risk activities and priorities for next year."),
  h(1, "Conclusion"),
  t("Summarise the risk situation and the most important actions."),
  h(1, "Exhibit"),
];

const riskCatalog = [
  h(1, "Introduction"),
  t("This catalog lists the company's registered risk scenarios with their current risk level and expected annual loss."),
  h(1, "Risk matrix"),
  live("riskMatrix"),
  { ...h(1, "Risk scenarios"), pageBreakBefore: true },
  live("riskCatalog"),
  h(1, "Recommendations"),
  live("recommendations", { status: "all" }),
];

const businessContinuityPlan = [
  h(1, "Purpose and scope"),
  t("This plan describes how the company keeps critical activities running, or restores them, after a serious disruption."),
  h(1, "Critical business processes"),
  t("List the processes the company cannot be without, and how long each can be down."),
  { ...h(1, "Business impact analysis"), pageBreakBefore: true },
  live("bia"),
  h(1, "Related risk scenarios"),
  live("riskCatalog", { exposure: "business_interruption" }),
  { ...h(1, "Recovery strategies"), pageBreakBefore: true },
  t("Describe alternative premises, suppliers, IT recovery and other measures for each critical process."),
  h(1, "Crisis organisation and roles"),
  t("- Crisis manager\n- Communication responsible\n- IT recovery responsible\n- Contact list"),
  h(1, "Communication"),
  t("Describe how employees, customers, suppliers, authorities and media are informed."),
  h(1, "Testing and maintenance"),
  t("Describe how often the plan is tested and reviewed, and who is responsible."),
];

const projectRiskPlan = [
  h(1, "Project description"),
  t("Describe the project, its goals, budget and timeline."),
  h(1, "Risk management approach"),
  t("Describe how project risks are identified, assessed, treated and followed up."),
  h(1, "Roles and responsibilities"),
  t("- Project owner\n- Project manager\n- Risk owners"),
  { ...h(1, "Risk criteria"), pageBreakBefore: true },
  live("riskMatrix"),
  h(1, "Project risk register"),
  live("riskCatalog", { exposure: "project" }),
  h(1, "Risk treatment"),
  live("recommendations", { status: "assigned" }),
  h(1, "Monitoring and reporting"),
  t("Describe how often risks are reviewed and reported during the project."),
];

export const REPORT_TEMPLATES = {
  risk_management_report: { name: "Risk Management Report", blocks: riskManagementReport },
  risk_catalog: { name: "Risk Catalog", blocks: riskCatalog },
  business_continuity_plan: { name: "Business Continuity Plan", blocks: businessContinuityPlan },
  project_risk_plan: { name: "Project Risk Management Plan", blocks: projectRiskPlan },
  blank: { name: "Blank report", blocks: [h(1, "Introduction"), t("")] },
};

export function templateBlocks(key) {
  const template = REPORT_TEMPLATES[key] ?? REPORT_TEMPLATES.blank;
  return structuredClone(template.blocks).map((b) => ({ level: 1, title: "", text: "", options: {}, pageBreakBefore: false, ...b }));
}

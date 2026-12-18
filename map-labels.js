// Display labels and fixed tables shared by the map views. No state; loaded before map.js.
window.MapLabels = (function () {
  "use strict";

  // Plain English for each code-set label. KIND3 groups them for the charts and tiles.
  var KIND3 = {
    they_lead: "first",
    race: "first",
    head_to_head: "both",
    demand: "need",
  };
  var K3NAME = {
    first: "They shipped first",
    both: "Both ship it",
    need: "Shows a need",
  };
  var K3TIP = {
    first:
      "Someone else shipped or announced what one of our capabilities does, and ours is not released yet.",
    both: "Someone else now offers what one of our capabilities does, and ours is available too.",
    need: "A rule, standard, study or incident that shows buyers need what one of our capabilities does.",
  };
  var STATP = {
    released: "available",
    in_progress: "still in progress",
    planned: "only planned",
    unknown: "not confirmed as shipped",
  };
  var OPPILL = {
    covered: ["cov", "Works with what we ship today"],
    roadmap: ["road", "Needs roadmap work"],
    gap: ["gapp", "Needs something new"],
  };
  var ELAB = {
    they_lead: "They lead",
    demand: "Demand signal",
    race: "Both building",
    head_to_head: "Head to head",
    adjacent: "No direct overlap",
  };
  var ETIP = {
    they_lead:
      "Someone ships it (available or in preview). Our capability it touches is in progress, planned or of unknown status.",
    demand:
      "A policy, standard, research finding or incident that creates a need one of our capabilities meets.",
    race: "Someone announced it but it is not available, and our capability is not released either.",
    head_to_head: "Someone ships it and our capability is released.",
    adjacent:
      "A real event with no our products capability it touches directly.",
  };
  var ECLS = {
    they_lead: "lead",
    demand: "hyp",
    race: "roadmap",
    head_to_head: "covered",
    adjacent: "",
  };
  var ERANK = {
    they_lead: 4,
    demand: 3,
    race: 2,
    head_to_head: 1,
    adjacent: 0,
    "": -1,
  };
  var ETYPE = {
    product_launch: "Launch",
    feature_release: "Feature release",
    open_source_release: "Open source release",
    partnership: "Partnership",
    funding: "Funding",
    acquisition: "Acquisition",
    standard_or_spec: "Standard or spec",
    policy_or_regulation: "Policy or regulation",
    research: "Research",
    incident: "Incident",
    other: "Other",
  };
  var SHIP = {
    generally_available: "available now",
    preview: "preview",
    announced: "announced, not available",
    not_stated: "",
  };
  var KIND = {
    product_or_offering: "Product or offering",
    product_initiative: "Product initiative",
    go_to_market: "Go-to-market",
  };
  var LAB = { covered: "Exists today", roadmap: "Roadmap", gap: "Gap" };
  var LABTIP = {
    covered:
      "Every capability it relies on is released and no new feature is named.",
    roadmap: "Needs work that is in progress or planned.",
    gap: "Needs a new feature, or relies on a capability whose status no meeting states.",
  };
  var NEXT = {
    investigate: "Investigate",
    prototype: "Prototype",
    develop_story: "Develop a story",
    propose_feature: "Propose a feature",
    pass: "Pass",
  };
  var DEV = ["prototype", "develop_story", "propose_feature"];
  var SRCKIND = {
    lab_disclosure: "Lab disclosure",
    incident_database: "Incident database",
    vulnerability_catalog: "Vulnerability catalog",
    security_news: "Security news",
    business_news: "Business news",
    research: "Research",
    policy: "Policy",
    competitor: "Competitor",
    customer_problem: "Customer problem",
    team_signal: "Team signal",
    search: "Web search",
  };
  var SEV = { critical: 4, high: 3, medium: 2, low: 1 };
  var STATUS = {
    ok: "Loaded",
    quiet: "Loaded, nothing new",
    stale: "Stale",
    failed: "Failed",
    not_connected: "Not connected",
    inactive: "Inactive, not searched",
    skipped: "Not searched this run",
  };
  var TREND_MIN_DAYS = 7;
  var OPPVIEWS = ["opps", "supports", "ready", "features"];
  var HASH = {
    home: "overview",
    eco: "ai-news",
    opps: "opportunities",
    caps: "capabilities",
    sources: "sources",
    conn: "not-connected",
  };
  var SHOW = 6;
  // ---- tabs, filters, chips, exports
  var TABS = [
    ["opps", "All opportunities"],
    ["features", "Feature proposals"],
  ];
  var TICKET_NAMES = {
    github: "GitHub",
    linear: "Linear",
    jira: "Jira",
    asana: "Asana",
    webhook: "Webhook",
  };

  return {
    KIND3: KIND3,
    K3NAME: K3NAME,
    K3TIP: K3TIP,
    STATP: STATP,
    OPPILL: OPPILL,
    ELAB: ELAB,
    ETIP: ETIP,
    ECLS: ECLS,
    ERANK: ERANK,
    ETYPE: ETYPE,
    SHIP: SHIP,
    KIND: KIND,
    LAB: LAB,
    LABTIP: LABTIP,
    NEXT: NEXT,
    DEV: DEV,
    SRCKIND: SRCKIND,
    SEV: SEV,
    STATUS: STATUS,
    TREND_MIN_DAYS: TREND_MIN_DAYS,
    OPPVIEWS: OPPVIEWS,
    HASH: HASH,
    SHOW: SHOW,
    TABS: TABS,
    TICKET_NAMES: TICKET_NAMES,
  };
})();

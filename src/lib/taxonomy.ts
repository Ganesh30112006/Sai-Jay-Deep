// Single source of truth for business topics, used by the server (all engines) and the UI filters.

export const TOPICS = [
  "Product Quality",
  "Delivery",
  "Customer Support",
  "Pricing",
  "User Experience",
  "Performance",
  "Packaging",
  "Account & Billing",
] as const;

export type Topic = (typeof TOPICS)[number];
export const GENERAL_TOPIC = "General Feedback";

// Whole-word patterns. `\b` boundaries stop "happy" matching "app", "charger" matching "charge", etc.
const TOPIC_PATTERNS: Record<Topic, RegExp> = {
  "Product Quality": /\b(quality|durab(?:le|ility)|defect(?:ive|s)?|faulty|broke(?:n)?|build quality|material|well made|cheaply made|sturdy|flimsy|works? (?:great|well|fine|as (?:intended|described))|stopped working|malfunction\w*|premium|craftsmanship)\b/i,
  Delivery: /\b(deliver(?:y|ed|ies|ing)?|ship(?:ping|ped|ment)?|courier|dispatch(?:ed)?|arriv(?:e|ed|al)|transit|tracking|late|delay(?:ed|s)?|on time|lost (?:my )?(?:bag|package|parcel|luggage)|parcel|flight|cancel(?:led|ed|lation)?)\b/i,
  "Customer Support": /\b(support|customer service|service desk|agent|representative|rep|helpdesk|help desk|ticket|call(?:ed)? back|on hold|hold time|response time|respond(?:ed)?|reply|replied|chat|staff|refund request|complaint team)\b/i,
  Pricing: /\b(price[sd]?|pricing|cost(?:s|ly)?|expensive|cheap(?:er)?|overpriced|afford\w*|value for money|discount\w*|fees?|surcharge|charged? (?:me|twice|extra)|worth (?:the|it))\b/i,
  "User Experience": /\b(ui|ux|app|application|website|site|interface|navigation|navigate|user[- ]friendly|intuitive|confusing|easy to use|hard to use|layout|design|dashboard|onboarding|setup|set up|checkout)\b/i,
  Performance: /\b(speed|slow(?:ly|er)?|lag(?:gy|s)?|sluggish|performance|crash(?:es|ed|ing)?|freez(?:e|es|ing)|uptime|downtime|load(?:ing)? time|battery|latency|responsive|unresponsive|timeout)\b/i,
  Packaging: /\b(packag(?:e|ing|ed)|box(?:es)?|unbox(?:ing)?|carton|wrapp(?:ing|ed)|bubble wrap|seal(?:ed)?)\b/i,
  "Account & Billing": /\b(account|login|log in|sign[- ]?in|password|billing|bill(?:ed)?|invoice|subscription|renewal|payment|paid|refund(?:ed)?|charged|credit card|upi)\b/i,
};

/** Rule-based topic detection with whole-word matching. Returns at most `max` topics, or ["General Feedback"]. */
export function detectTopics(text: string, max = 3): string[] {
  const hits: Array<{ topic: Topic; index: number }> = [];
  for (const topic of TOPICS) {
    const m = TOPIC_PATTERNS[topic].exec(text);
    if (m) hits.push({ topic, index: m.index });
  }
  if (hits.length === 0) return [GENERAL_TOPIC];
  // Keep the topics mentioned earliest in the text, which is usually the main point.
  return hits.sort((a, b) => a.index - b.index).slice(0, max).map((h) => h.topic);
}

/** Keeps only topics from the allowed list (used to validate LLM output). */
export function sanitizeTopics(topics: unknown): string[] {
  if (!Array.isArray(topics)) return [GENERAL_TOPIC];
  const allowed = new Set<string>(TOPICS);
  const clean = Array.from(new Set(topics.filter((t): t is string => typeof t === "string" && allowed.has(t)))).slice(0, 3);
  return clean.length ? clean : [GENERAL_TOPIC];
}

type Tone = "Positive" | "Negative" | "Neutral";

// Rule-based follow-up actions per topic. These are suggestions, clearly labelled as rule-based in the UI.
const ACTIONS: Record<string, Record<Tone, string>> = {
  "Product Quality": {
    Negative: "Log the defect with the quality team and offer the customer a replacement or repair.",
    Positive: "Share this praise with the product team and consider it for testimonials.",
    Neutral: "Follow up to learn what would make the product better for this customer.",
  },
  Delivery: {
    Negative: "Check the order's shipment record with the courier and update the customer on the status.",
    Positive: "Pass this feedback to the logistics team as a sign that current delivery standards are working.",
    Neutral: "Monitor delivery times for this route to see whether the experience is consistent.",
  },
  "Customer Support": {
    Negative: "Review this support case, contact the customer, and check response times for the queue involved.",
    Positive: "Recognise the support agent involved and use the case as a training example.",
    Neutral: "Check whether the customer's question was fully resolved.",
  },
  Pricing: {
    Negative: "Pass the price concern to the pricing team and check whether a discount or plan change applies.",
    Positive: "Use this value-for-money feedback in marketing material.",
    Neutral: "Track price-related comments to see if a pattern appears.",
  },
  "User Experience": {
    Negative: "Share the usability problem with the design team and try to reproduce the issue.",
    Positive: "Note which part of the experience the customer liked and keep it in future changes.",
    Neutral: "Collect more detail on the customer's journey to find small improvements.",
  },
  Performance: {
    Negative: "Raise the speed or stability issue with engineering and ask the customer for device or version details.",
    Positive: "Record this as confirmation that recent performance work is noticed by customers.",
    Neutral: "Keep monitoring performance metrics for the reported area.",
  },
  Packaging: {
    Negative: "Check packing standards for this order and arrange a replacement if the item was damaged.",
    Positive: "Share the packaging feedback with the fulfilment team.",
    Neutral: "Keep packaging feedback under review for patterns.",
  },
  "Account & Billing": {
    Negative: "Verify the customer's billing or account record and correct any error quickly.",
    Positive: "Note that the billing or account process worked well for this customer.",
    Neutral: "Confirm that the customer's account or billing question has been answered.",
  },
  [GENERAL_TOPIC]: {
    Negative: "Contact the customer to understand the problem and route it to the right team.",
    Positive: "Thank the customer and consider asking for a public review.",
    Neutral: "No immediate action needed; keep this for trend tracking.",
  },
};

export function ruleBasedAction(topic: string, sentiment: Tone): string {
  return (ACTIONS[topic] || ACTIONS[GENERAL_TOPIC])[sentiment];
}

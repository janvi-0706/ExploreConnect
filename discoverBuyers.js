const cheerio = require("cheerio");

const PLATFORMS = [
  "LinkedIn",
  "Company Websites",
  "Business Directory",
  "Trade Portal",
  "Google Search",
];

const BUSINESS_TYPES = [
  "wholesalers",
  "distributors",
  "retailers",
  "importers",
  "gift stores",
  "spiritual product sellers",
  "meditation equipment suppliers",
  "handicraft buyers",
];

const COMPANY_SUFFIXES =
  /\b(INC\.?|LLC|LTD\.?|LIMITED|PRIVATE LIMITED|PVT\.?\s*LTD\.?|CORP\.?|CO\.?|GMBH|SA|AG|PLC)\b/i;

const PRIORITY_KEYWORDS = [
  { keyword: "procurement", designation: "Procurement Manager", score: 10 },
  { keyword: "purchasing", designation: "Purchasing Manager", score: 10 },
  { keyword: "buyer", designation: "Buyer", score: 9 },
  { keyword: "sourcing", designation: "Sourcing Manager", score: 9 },
  { keyword: "import", designation: "Import Manager", score: 8 },
  { keyword: "business.development", designation: "Business Development", score: 8 },
  { keyword: "sales", designation: "Sales Manager", score: 5 },
  { keyword: "wholesale", designation: "Wholesale Contact", score: 5 },
  { keyword: "contact", designation: "Business Contact", score: 4 },
  { keyword: "info", designation: "General Inquiry", score: 3 },
];

const BLOCKED_EMAIL_PATTERNS = [
  /noreply|no-reply|donotreply|mailer-daemon|postmaster|abuse|unsubscribe|privacy|legal|support@wordpress/i,
  /@(example\.com|test\.com|sentry\.io|wixpress\.com|users\.noreply|facebook\.com|twitter\.com|linkedin\.com|instagram\.com|youtube\.com|google\.com|apple\.com|cloudflare\.com|github\.com|schema\.org)/i,
  /\.(png|jpg|jpeg|gif|svg|webp|css|js)$/i,
];

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi;

// Pool of realistic User-Agent strings to rotate through
const USER_AGENTS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0",
  "Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:128.0) Gecko/20100101 Firefox/128.0",
];

// Keep a single USER_AGENT for backward compat with page-scraping calls
const USER_AGENT = USER_AGENTS[0];

function getRandomUserAgent() {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Random delay between min and max milliseconds to appear more human-like
function randomDelay(minMs = 1500, maxMs = 4000) {
  const ms = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
  return sleep(ms);
}

function isValidEmail(email) {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

function isBlockedEmail(email) {
  return BLOCKED_EMAIL_PATTERNS.some((pattern) => pattern.test(email));
}

function normalizeCompanyKey(name) {
  return (name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function cleanCompanyName(name) {
  return (name || "")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^[\d.\s]+/, "")
    .replace(/^the\s+/i, "")
    .slice(0, 120);
}

function decodeDuckDuckGoUrl(href) {
  if (!href) return null;
  if (href.startsWith("http")) return href;
  const match = href.match(/uddg=([^&]+)/);
  if (match) return decodeURIComponent(match[1]);
  return href;
}

function buildPlatformQueries(product, country) {
  const countryPart = country ? ` ${country}` : "";
  const businessTerms = BUSINESS_TYPES.slice(0, 4).join(" OR ");

  return {
    LinkedIn: `site:linkedin.com/company "${product}" ${businessTerms}${countryPart}`,
    "Company Websites": `"${product}" ${businessTerms} contact email${countryPart}`,
    "Business Directory": `"${product}" ${businessTerms} "business directory" email${countryPart}`,
    "Trade Portal": `"${product}" importer buyer shipments trade data${countryPart}`,
    "Google Search": `"${product}" importer buyer "shipments"${countryPart}`,
  };
}

function getExtraTradeQueries(product, country) {
  const countryPart = country ? ` ${country}` : "";
  return [
    `"${product}" largest importer buyer shipments${countryPart}`,
    `"${product}" import data buyers list${countryPart}`,
    `site:volza.com OR site:importgenius.com OR site:panjiva.com "${product}" importer${countryPart}`,
  ];
}

function scoreEmail(email) {
  const local = email.split("@")[0].toLowerCase();
  let best = { designation: "Business Contact", score: 1 };

  for (const item of PRIORITY_KEYWORDS) {
    if (local.includes(item.keyword) && item.score > best.score) {
      best = { designation: item.designation, score: item.score };
    }
  }

  return best;
}

function emailToContactName(email) {
  const local = email.split("@")[0];
  const cleaned = local.replace(/\d+/g, "").replace(/[._-]+/g, " ").trim();
  if (!cleaned || cleaned.length < 2) return "";
  return cleaned
    .split(" ")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

function domainToCompany(url) {
  try {
    const hostname = new URL(url.startsWith("http") ? url : `https://${url}`).hostname;
    const name = hostname.replace(/^www\./, "").split(".")[0];
    return name.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  } catch {
    return "";
  }
}

function normalizeWebsite(url) {
  if (!url) return "";
  try {
    const parsed = new URL(url.startsWith("http") ? url : `https://${url}`);
    return parsed.hostname.replace(/^www\./, "");
  } catch {
    return url.replace(/^https?:\/\/(www\.)?/, "").split("/")[0];
  }
}

function guessCountryFromUrl(url, fallback = "") {
  const tldMap = {
    ".uk": "UK",
    ".de": "Germany",
    ".fr": "France",
    ".au": "Australia",
    ".ca": "Canada",
    ".in": "India",
    ".jp": "Japan",
    ".cn": "China",
    ".nl": "Netherlands",
    ".it": "Italy",
    ".es": "Spain",
    ".br": "Brazil",
  };

  try {
    const hostname = new URL(url.startsWith("http") ? url : `https://${url}`).hostname;
    for (const [tld, country] of Object.entries(tldMap)) {
      if (hostname.endsWith(tld)) return country;
    }
  } catch {
    // ignore
  }

  return fallback || "Unknown";
}

const COMPANY_SUFFIXES_LIST = [
  "PRIVATE LIMITED",
  "PVT. LTD.",
  "PVT LTD",
  "INC.",
  "INC",
  "LLC",
  "LTD.",
  "LTD",
  "LIMITED",
  "CORP.",
  "CORP",
  "CO.",
];

function extractCompaniesFromText(text) {
  if (!text) return [];

  const found = new Set();

  for (const suffix of COMPANY_SUFFIXES_LIST) {
    const escaped = suffix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(
      `([A-Z][A-Za-z0-9&.,'\\- ]{1,80}\\s+${escaped})\\s*[:\\-–]`,
      "gi"
    );
    let match;
    while ((match = pattern.exec(text)) !== null) {
      const name = cleanCompanyName(match[1]);
      if (name.length >= 4) found.add(name);
    }
  }

  const chunks = text.split(/\n/);
  for (const chunk of chunks) {
    const trimmed = chunk.replace(/^[\d.\s]+/, "").trim();
    for (const suffix of COMPANY_SUFFIXES_LIST) {
      const escaped = suffix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const lineMatch = trimmed.match(
        new RegExp(`^([A-Z][A-Za-z0-9&.,'\\- ]{1,80}\\s+${escaped})\\s*[:\\-–]`, "i")
      );
      if (lineMatch) {
        const name = cleanCompanyName(lineMatch[1]);
        if (name.length >= 4) found.add(name);
      }
    }
  }

  return [...found];
}

function titleToCompanyName(title) {
  if (!title) return "";

  let name = title.split("|")[0].split(" - ")[0].split(":")[0].trim();
  name = cleanCompanyName(name);

  if (name.length < 4) return "";
  if (/^(top|best|list|buyers?|importers?|how to|what is)/i.test(name)) return "";

  return name;
}

function isImporterContext(text) {
  return /importer|import|buyer|shipments?|wholesale|distributor|procurement|sourcing/i.test(text || "");
}

async function fetchWithTimeout(url, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": getRandomUserAgent(),
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
      signal: controller.signal,
      redirect: "follow",
    });
    clearTimeout(timer);

    if (!response.ok) return null;
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("text/html") && !contentType.includes("text/plain")) {
      return null;
    }

    return await response.text();
  } catch {
    clearTimeout(timer);
    return null;
  }
}

// Detect whether the HTML response is a bot-detection/CAPTCHA page
function isDuckDuckGoCaptcha(html) {
  if (!html) return false;
  return (
    html.includes("anomaly-modal") ||
    html.includes("challenge-form") ||
    html.includes("bots use DuckDuckGo") ||
    html.includes("confirm this search was made by a human")
  );
}

async function searchDuckDuckGo(query, maxResults = 8) {
  const MAX_RETRIES = 3;
  let lastHtml = null;

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    // Increase delay between retries with some randomization
    if (attempt > 0) {
      const backoffMs = (attempt * 3000) + Math.floor(Math.random() * 3000) + 2000;
      console.log(`[DuckDuckGo] Retry ${attempt}/${MAX_RETRIES} — waiting ${backoffMs}ms...`);
      await sleep(backoffMs);
    }

    const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const ua = getRandomUserAgent();

    try {
      const response = await fetch(searchUrl, {
        headers: {
          "User-Agent": ua,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
          "Accept-Encoding": "gzip, deflate, br",
          Referer: "https://html.duckduckgo.com/",
          DNT: "1",
          Connection: "keep-alive",
          "Upgrade-Insecure-Requests": "1",
          "Cache-Control": "max-age=0",
        },
        signal: controller.signal,
        redirect: "follow",
      });
      clearTimeout(timer);

      if (!response.ok) {
        console.log(`[DuckDuckGo] HTTP ${response.status} for query: ${query.slice(0, 60)}...`);
        continue;
      }

      const html = await response.text();
      lastHtml = html;

      // Check if we got a CAPTCHA page
      if (isDuckDuckGoCaptcha(html)) {
        console.log(`[DuckDuckGo] CAPTCHA detected on attempt ${attempt + 1} for: ${query.slice(0, 60)}...`);
        continue;
      }

      // Parse successful results
      const $ = cheerio.load(html);
      const results = [];

      $(".result, .web-result").each((_, el) => {
        if (results.length >= maxResults) return false;

        const link = $(el).find("a.result__a, a.result-link").first();
        const title = link.text().trim();
        const href = decodeDuckDuckGoUrl(link.attr("href"));
        const snippet = $(el).find(".result__snippet, .result-snippet").text().trim();

        if (href && title) {
          results.push({ title, url: href, snippet });
        }
      });

      if (results.length > 0) {
        return results;
      }

      // Got a valid page but no results parsed — try alternate selectors
      const altResults = [];
      $("a[href*='uddg=']").each((_, el) => {
        if (altResults.length >= maxResults) return false;
        const $link = $(el);
        const title = $link.text().trim();
        const href = decodeDuckDuckGoUrl($link.attr("href"));
        if (href && title && title.length > 5) {
          const snippet = $link.parent().text().replace(title, "").trim().slice(0, 300);
          altResults.push({ title, url: href, snippet });
        }
      });

      if (altResults.length > 0) {
        return altResults;
      }

      // Page loaded but truly no results (empty search, not CAPTCHA)
      console.log(`[DuckDuckGo] No results parsed on attempt ${attempt + 1} for: ${query.slice(0, 60)}...`);

    } catch (err) {
      clearTimeout(timer);
      console.log(`[DuckDuckGo] Fetch error on attempt ${attempt + 1}: ${err.message}`);
    }
  }

  console.log(`[DuckDuckGo] All ${MAX_RETRIES} attempts exhausted for: ${query.slice(0, 60)}...`);
  return [];
}

function extractEmailsFromText(text) {
  if (!text) return [];
  const matches = text.match(EMAIL_REGEX) || [];
  return [...new Set(matches.map((e) => e.toLowerCase()))];
}

function pickBestEmail(emails) {
  const valid = emails
    .filter((email) => isValidEmail(email) && !isBlockedEmail(email))
    .map((email) => ({ email, ...scoreEmail(email) }))
    .sort((a, b) => b.score - a.score);

  return valid[0] || null;
}

function buildLead({
  companyName,
  email = "",
  contactPerson = "",
  designation = "Importer",
  website = "",
  country = "Unknown",
  sourcePlatform,
  product,
  hasEmail = false,
}) {
  const name = cleanCompanyName(companyName);
  if (!name) return null;

  return {
    companyName: name,
    contactPerson: contactPerson || (email ? emailToContactName(email) : ""),
    designation: email ? designation : "Importer / Buyer",
    email: email || "",
    website,
    country,
    sourcePlatform,
    productsInterestedIn: product,
    hasEmail: Boolean(hasEmail && email),
    needsEmail: !email,
  };
}

function extractLeadsFromSnippet(result, platform, product, country) {
  const leads = [];
  const context = `${result.title} ${result.snippet}`;
  const website = normalizeWebsite(result.url);

  const best = pickBestEmail(extractEmailsFromText(context));
  if (best) {
    const lead = buildLead({
      companyName: titleToCompanyName(result.title) || domainToCompany(result.url),
      email: best.email,
      designation: best.designation,
      website,
      country: country || guessCountryFromUrl(result.url, "Unknown"),
      sourcePlatform: platform,
      product,
      hasEmail: true,
    });
    if (lead) leads.push(lead);
  }

  if (isImporterContext(context)) {
    const companies = extractCompaniesFromText(context);
    for (const companyName of companies) {
      if (best && normalizeCompanyKey(companyName) === normalizeCompanyKey(titleToCompanyName(result.title))) {
        continue;
      }
      const lead = buildLead({
        companyName,
        website,
        country: country || guessCountryFromUrl(result.url, "Unknown"),
        sourcePlatform: platform,
        product,
        hasEmail: false,
      });
      if (lead) leads.push(lead);
    }

    if (!companies.length) {
      const titleCompany = titleToCompanyName(result.title);
      if (titleCompany && COMPANY_SUFFIXES.test(titleCompany)) {
        const lead = buildLead({
          companyName: titleCompany,
          website,
          country: country || guessCountryFromUrl(result.url, "Unknown"),
          sourcePlatform: platform,
          product,
          hasEmail: false,
        });
        if (lead) leads.push(lead);
      }
    }
  }

  return leads;
}

async function extractLeadsFromPage(result, platform, product, country) {
  const pageUrl = result.url;
  const html = await fetchWithTimeout(pageUrl, 10000);
  if (!html) return [];

  const $ = cheerio.load(html);
  $("script, style, noscript").remove();

  const pageText = $("body").text();
  const mailtoLinks = [];
  $("a[href^='mailto:']").each((_, el) => {
    const href = $(el).attr("href") || "";
    mailtoLinks.push(href.replace(/^mailto:/i, "").split("?")[0]);
  });

  const allEmails = [
    ...extractEmailsFromText(pageText),
    ...mailtoLinks.map((e) => e.toLowerCase()),
  ];

  const website = normalizeWebsite(pageUrl);
  const resolvedCountry = guessCountryFromUrl(pageUrl, country || "Unknown");
  const leads = [];

  const pageCompany =
    $("meta[property='og:site_name']").attr("content") ||
    titleToCompanyName($("title").text()) ||
    titleToCompanyName(result.title) ||
    domainToCompany(pageUrl);

  const best = pickBestEmail(allEmails);
  if (best) {
    const lead = buildLead({
      companyName: pageCompany,
      email: best.email,
      designation: best.designation,
      website,
      country: resolvedCountry,
      sourcePlatform: platform,
      product,
      hasEmail: true,
    });
    if (lead) leads.push(lead);
  }

  const companies = extractCompaniesFromText(pageText);
  for (const companyName of companies) {
    const lead = buildLead({
      companyName,
      website,
      country: resolvedCountry,
      sourcePlatform: platform,
      product,
      hasEmail: false,
    });
    if (lead) leads.push(lead);
  }

  if (!leads.length && isImporterContext(pageText) && pageCompany) {
    const lead = buildLead({
      companyName: pageCompany,
      website,
      country: resolvedCountry,
      sourcePlatform: platform,
      product,
      hasEmail: false,
    });
    if (lead) leads.push(lead);
  }

  return leads;
}

function dedupeKey(item) {
  if (item.email) return `email:${item.email.trim().toLowerCase()}`;
  return `company:${normalizeCompanyKey(item.companyName)}`;
}

function dedupeResults(results) {
  const seen = new Set();
  return results.filter((item) => {
    const key = dedupeKey(item);
    if (!key || key === "company:") return false;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function isDuplicateLead(lead, existingEmails, existingCompanies, currentBatch) {
  if (lead.email && existingEmails.has(lead.email.trim().toLowerCase())) return true;
  const companyKey = normalizeCompanyKey(lead.companyName);
  if (!companyKey) return true;
  if (existingCompanies.has(companyKey)) return true;
  if (currentBatch.some((b) => dedupeKey(b) === dedupeKey(lead))) return true;
  return false;
}

function registerLead(lead, existingEmails, existingCompanies) {
  if (lead.email) existingEmails.add(lead.email.trim().toLowerCase());
  existingCompanies.add(normalizeCompanyKey(lead.companyName));
}

async function searchPlatform(platform, query, product, country, existingEmails, existingCompanies) {
  const searchResults = await searchDuckDuckGo(query, 8);
  const buyers = [];

  for (const result of searchResults) {
    let leads = extractLeadsFromSnippet(result, platform, product, country);

    if (!leads.length) {
      leads = await extractLeadsFromPage(result, platform, product, country);
      await sleep(300);
    } else {
      const pageLeads = await extractLeadsFromPage(result, platform, product, country);
      leads = [...leads, ...pageLeads];
      await sleep(200);
    }

    for (const lead of leads) {
      if (isDuplicateLead(lead, existingEmails, existingCompanies, buyers)) continue;
      buyers.push(lead);
      if (buyers.length >= 8) break;
    }

    if (buyers.length >= 8) break;
  }

  return buyers;
}

async function search({
  product,
  country = "",
  platforms = PLATFORMS,
  existingEmails = new Set(),
  existingCompanies = new Set(),
}) {
  if (!product || !product.trim()) {
    throw new Error("Product search term is required");
  }

  const selectedPlatforms = platforms.length ? platforms : PLATFORMS;
  const queries = buildPlatformQueries(product.trim(), country.trim());
  const emailSet = new Set([...existingEmails].map((e) => e.toLowerCase()));
  const companySet = new Set([...existingCompanies].map((c) => normalizeCompanyKey(c)));
  const allResults = [];

  for (const platform of selectedPlatforms) {
    const queriesToRun = [queries[platform]].filter(Boolean);

    if (platform === "Trade Portal") {
      queriesToRun.push(...getExtraTradeQueries(product.trim(), country.trim()));
    }

    for (const query of queriesToRun) {
      try {
        const platformResults = await searchPlatform(
          platform,
          query,
          product.trim(),
          country.trim(),
          emailSet,
          companySet
        );

        for (const buyer of platformResults) {
          if (isDuplicateLead(buyer, emailSet, companySet, allResults)) continue;
          registerLead(buyer, emailSet, companySet);
          allResults.push(buyer);
        }
      } catch {
        // Continue with other queries
      }

      await randomDelay(2000, 5000);
      if (allResults.length >= 25) break;
    }

    if (allResults.length >= 25) break;
  }

  return dedupeResults(allResults).sort((a, b) => {
    if (a.hasEmail !== b.hasEmail) return a.hasEmail ? -1 : 1;
    return a.companyName.localeCompare(b.companyName);
  });
}

function resultsToCSV(results) {
  const header = "Company Name,Contact Person,Designation,Email Address,Website,Country,Source Platform";
  const rows = results.map((b) =>
    [
      b.companyName,
      b.contactPerson,
      b.designation,
      b.email,
      b.website,
      b.country,
      b.sourcePlatform,
    ]
      .map((val) => `"${String(val || "").replace(/"/g, '""')}"`)
      .join(",")
  );
  return [header, ...rows].join("\n");
}

module.exports = {
  PLATFORMS,
  BUSINESS_TYPES,
  search,
  resultsToCSV,
  isValidEmail,
  normalizeCompanyKey,
};

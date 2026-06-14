require("dotenv").config();
const cheerio = require("cheerio");

const PLATFORMS = [
  "LinkedIn",
  "Company Websites",
  "Business Directory",
  "Trade Portal",
  "Google Search",
  "Facebook",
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

const USER_AGENT = USER_AGENTS[0];

function getRandomUserAgent() {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

function decodeSearchUrl(href) {
  if (!href) return null;
  let decoded = href;
  if (href.startsWith("//")) {
    decoded = "https:" + href;
  }
  const match = decoded.match(/[?&](?:url|q|uddg)=([^&]+)/);
  if (match) {
    return decodeURIComponent(match[1]);
  }
  if (decoded.startsWith("http")) {
    return decoded;
  }
  return null;
}

function decodeGoogleUrl(href) {
  return decodeSearchUrl(href);
}

function isGoogleBlocked(html) {
  if (!html) return false;
  return (
    html.includes("detected unusual traffic") ||
    html.includes("captcha") ||
    html.includes("sorry/index") ||
    html.includes("Our systems have detected unusual traffic")
  );
}

// --- UTILITIES & HELPERS ---

function normalizeWebsite(urlStr) {
  if (!urlStr) return "";
  try {
    let clean = urlStr.trim().toLowerCase();
    if (!/^https?:\/\//i.test(clean)) {
      clean = "http://" + clean;
    }
    const parsed = new URL(clean);
    return parsed.hostname.replace(/^www\./i, "");
  } catch {
    return urlStr;
  }
}

function domainToCompany(urlStr) {
  const domain = normalizeWebsite(urlStr);
  if (!domain) return "";
  const parts = domain.split(".");
  const name = parts[0] || "";
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function scoreEmail(email) {
  const clean = email.toLowerCase().trim();
  const localPart = clean.split("@")[0] || "";
  
  let bestMatch = { score: 1, designation: "General Contact" };
  
  for (const item of PRIORITY_KEYWORDS) {
    if (localPart.includes(item.keyword)) {
      if (item.score > bestMatch.score) {
        bestMatch = { score: item.score, designation: item.designation };
      }
    }
  }
  
  return bestMatch;
}

function emailToContactName(email) {
  const localPart = email.split("@")[0] || "";
  const generics = ["info", "sales", "contact", "support", "admin", "office", "mail", "hello", "careers", "jobs"];
  if (generics.includes(localPart)) return "";
  
  const parts = localPart.split(/[._-]/).filter(Boolean);
  if (parts.length === 0) return "";
  
  return parts
    .map(p => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" ");
}

function titleToCompanyName(title) {
  if (!title) return "";
  const parts = title.split(/[|\-–—:]/);
  for (const part of parts) {
    const clean = part.trim();
    if (COMPANY_SUFFIXES.test(clean)) {
      return clean;
    }
  }
  const fallback = parts[0]?.trim();
  if (fallback && fallback.length > 3 && fallback.length < 50) {
    return fallback;
  }
  return title.trim().slice(0, 50);
}

function guessCountryFromUrl(urlStr, defaultCountry = "Unknown") {
  const domain = normalizeWebsite(urlStr);
  if (!domain) return defaultCountry;
  const ext = domain.split(".").pop();
  
  const countryMapping = {
    uk: "United Kingdom",
    us: "USA",
    ca: "Canada",
    au: "Australia",
    de: "Germany",
    fr: "France",
    it: "Italy",
    nl: "Netherlands",
    in: "India",
    np: "Nepal",
    jp: "Japan",
    cn: "China",
    nz: "New Zealand",
    sg: "Singapore",
    my: "Malaysia",
    za: "South Africa",
  };
  
  return countryMapping[ext] || defaultCountry;
}

function isImporterContext(text) {
  if (!text) return false;
  const keywords = [
    "import", "export", "wholesaler", "wholesale", "distributor", "distribution",
    "retailer", "buyer", "procurement", "sourcing", "purchasing", "supplier", "dealer"
  ];
  const lower = text.toLowerCase();
  return keywords.some(k => lower.includes(k));
}

function extractCompaniesFromText(text) {
  if (!text) return [];
  const results = [];
  const regex = /([A-Z][a-zA-Z0-9&\s]{2,40}\s+(?:LLC|LTD|Inc|Incorporated|Corporation|Corp|Limited|GmbH|Co\.?))/g;
  let match;
  while ((match = regex.exec(text)) !== null) {
    if (match[1]) {
      const clean = match[1].trim().replace(/\s+/g, " ");
      if (clean.length > 3) {
        results.push(clean);
      }
    }
  }
  return [...new Set(results)].slice(0, 5);
}

async function fetchWithTimeout(url, timeout = 10000) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": getRandomUserAgent(),
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
      signal: controller.signal
    });
    clearTimeout(id);
    if (response.ok) {
      return await response.text();
    }
  } catch (err) {
    console.log(`[Fetch] Timeout/Error fetching website ${url}: ${err.message}`);
  } finally {
    clearTimeout(id);
  }
  return null;
}

function buildPlatformQueries(product, country, city) {
  const location = city || country || "";
  const locStr = location ? ` "${location}"` : "";
  
  return {
    "LinkedIn": `site:linkedin.com/company/ "${product}" (wholesaler OR importer OR buyer OR distributor)${locStr}`,
    "Company Websites": `"${product}" (wholesaler OR distributor OR importer OR buyer OR store)${locStr}`,
    "Business Directory": `(site:yelp.com OR site:yellowpages.com OR site:thomasnet.com) "${product}"${locStr}`,
    "Trade Portal": `(site:go4worldbusiness.com OR site:tradekey.com OR site:alibaba.com) "${product}"${locStr}`,
    "Google Search": `"${product}" (importer OR buyer OR wholesaler)${locStr}`,
    "Facebook": `site:facebook.com "${product} wholesaler"${locStr}`,
  };
}

function getExtraTradeQueries(product, country, city) {
  return [
    `site:go4worldbusiness.com/buyers/ "${product}"`,
    `site:tradekey.com/buy-offers/ "${product}"`
  ];
}

function getExtraCityQueries(product, city) {
  if (!city) return [];
  return [
    `"${product}" store in "${city}"`,
    `"${product}" wholesale in "${city}"`
  ];
}

function extractCountryFromComponents(components) {
  if (!components || !Array.isArray(components)) return "";
  const countryComponent = components.find(c => c.types && c.types.includes("country"));
  return countryComponent ? countryComponent.long_name : "";
}

// --- SEARCH ENGINE PROVIDERS ---

/**
 * Searches using Google Custom Search API
 */
async function searchCustomSearch(query, maxResults = 8) {
  const cseApiKey = process.env.GOOGLE_SEARCH_API_KEY || process.env.GOOGLE_CUSTOM_SEARCH_API_KEY;
  const cseId = process.env.GOOGLE_CSE_ID || process.env.GOOGLE_CUSTOM_SEARCH_CX;

  if (cseApiKey && cseId) {
    console.log(`[Custom Search] Running Google CSE search for: "${query}"`);
    try {
      const url = `https://www.googleapis.com/customsearch/v1?key=${cseApiKey}&cx=${cseId}&q=${encodeURIComponent(query)}&num=${maxResults}`;
      const response = await fetch(url);
      if (response.ok) {
        const data = await response.json();
        if (data.items && Array.isArray(data.items)) {
          return data.items.map(item => ({
            title: item.title || "",
            url: item.link || "",
            snippet: item.snippet || ""
          }));
        }
      } else {
        const errText = await response.text();
        console.log(`[Custom Search] API call failed: ${response.status}. Details: ${errText}`);
      }
    } catch (err) {
      console.log(`[Custom Search] Error: ${err.message}`);
    }
  }
  return null;
}

/**
 * Searches using Serper.dev API (Google Search - 2,500 free queries, card-free)
 */
async function searchSerper(query, maxResults = 8) {
  const apiKey = process.env.SERPER_API_KEY;
  if (!apiKey) return null;

  console.log(`[Serper] Running Google Search for: "${query}"`);
  try {
    const response = await fetch("https://google.serper.dev/search", {
      method: "POST",
      headers: {
        "X-API-KEY": apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        q: query,
        num: maxResults
      })
    });

    if (response.ok) {
      const data = await response.json();
      if (data.organic && Array.isArray(data.organic)) {
        return data.organic.map(item => ({
          title: item.title || "",
          url: item.link || item.url || "",
          snippet: item.snippet || ""
        }));
      }
    } else {
      console.log(`[Serper] API call failed: ${response.status}`);
    }
  } catch (err) {
    console.error("[Serper] Error:", err.message);
  }
  return null;
}

/**
 * Searches using free public SearxNG instances
 */
async function searchSearxNG(query, maxResults = 8) {
  const instances = [
    "https://searx.be",
    "https://search.disclosure.gdn",
    "https://searx.urih.com",
    "https://searx.work"
  ];
  
  for (const instance of instances) {
    try {
      const url = `${instance}/search?q=${encodeURIComponent(query)}&format=json`;
      console.log(`[SearxNG] Trying instance ${instance} for query: "${query}"`);
      const response = await fetch(url, {
        headers: {
          "User-Agent": getRandomUserAgent()
        }
      });
      
      if (response.ok) {
        const data = await response.json();
        if (data.results && Array.isArray(data.results)) {
          return data.results.slice(0, maxResults).map(item => ({
            title: item.title || "",
            url: item.url || "",
            snippet: item.content || item.snippet || ""
          }));
        }
      }
    } catch (err) {
      console.log(`[SearxNG] Instance ${instance} failed: ${err.message}`);
    }
  }
  return null;
}

/**
 * Fallback organic search via DuckDuckGo HTML site
 */
async function searchDuckDuckGo(query, maxResults = 8) {
  console.log(`[DuckDuckGo] Running HTML scraping for: "${query}"`);
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const ua = getRandomUserAgent();
  
  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": ua,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      }
    });
    
    if (!response.ok) {
      console.log(`[DuckDuckGo] HTTP ${response.status} for query: ${query}`);
      return [];
    }
    
    const html = await response.text();
    const $ = cheerio.load(html);
    const results = [];
    
    $(".web-result").each((_, el) => {
      if (results.length >= maxResults) return false;
      const $el = $(el);
      const linkEl = $el.find(".result__title a");
      const href = linkEl.attr("href");
      const resolvedUrl = decodeSearchUrl(href);
      
      if (!resolvedUrl || resolvedUrl.includes("duckduckgo.com")) return;
      
      const title = linkEl.text().trim();
      const snippet = $el.find(".result__snippet").text().trim();
      
      if (title && resolvedUrl) {
        results.push({ title, url: resolvedUrl, snippet });
      }
    });
    
    return results;
  } catch (err) {
    console.log(`[DuckDuckGo] Search error: ${err.message}`);
    return [];
  }
}

/**
 * Integrated Search Engine router (Google CSE -> Serper -> SearxNG -> DDG)
 */
async function searchSearchEngine(query, maxResults = 8) {
  const cseResults = await searchCustomSearch(query, maxResults);
  if (cseResults && cseResults.length > 0) return cseResults;

  const serperResults = await searchSerper(query, maxResults);
  if (serperResults && serperResults.length > 0) return serperResults;

  const searxResults = await searchSearxNG(query, maxResults);
  if (searxResults && searxResults.length > 0) return searxResults;

  return await searchDuckDuckGo(query, maxResults);
}

// --- LOCATION FINDERS ---

/**
 * Searches places via Google Places API
 */
async function searchGooglePlaces(product, city, country, maxResults = 15) {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY || process.env.PLACES_API_KEY;
  if (!apiKey) return [];

  const queries = [
    `${product} wholesaler in ${city} ${country}`.trim(),
    `${product} importer in ${city} ${country}`.trim(),
    `${product} distributor in ${city} ${country}`.trim(),
    `${product} store in ${city} ${country}`.trim()
  ];

  const allPlaces = [];
  const seenPlaceIds = new Set();

  for (const query of queries) {
    try {
      console.log(`[Google Maps] Querying Places API for: "${query}"`);
      const newApiUrl = "https://places.googleapis.com/v1/places:searchText";
      const response = await fetch(newApiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": apiKey,
          "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.websiteUri,places.internationalPhoneNumber,places.addressComponents"
        },
        body: JSON.stringify({
          textQuery: query,
          maxResultCount: Math.min(maxResults, 10)
        })
      });

      if (response.ok) {
        const data = await response.json();
        if (data.places && Array.isArray(data.places)) {
          for (const place of data.places) {
            if (seenPlaceIds.has(place.id)) continue;
            seenPlaceIds.add(place.id);
            
            const name = place.displayName?.text || "";
            const address = place.formattedAddress || "";
            const website = place.websiteUri || "";
            const phone = place.internationalPhoneNumber || "";
            const placeCountry = extractCountryFromComponents(place.addressComponents) || country || "Unknown";

            allPlaces.push({
              name,
              address,
              website,
              phone,
              country: placeCountry,
              source: "Google Maps"
            });
          }
        }
      } else {
        // Fallback to legacy
        const legacyUrl = `https://maps.googleapis.com/maps/api/place/textsearch/json?query=${encodeURIComponent(query)}&key=${apiKey}`;
        const legacyRes = await fetch(legacyUrl);
        if (legacyRes.ok) {
          const legacyData = await legacyRes.json();
          if (legacyData.results && Array.isArray(legacyData.results)) {
            const topResults = legacyData.results.slice(0, 5);
            for (const item of topResults) {
              if (seenPlaceIds.has(item.place_id)) continue;
              seenPlaceIds.add(item.place_id);

              const detailsUrl = `https://maps.googleapis.com/maps/api/place/details/json?place_id=${item.place_id}&fields=name,formatted_address,website,international_phone_number,address_components&key=${apiKey}`;
              const detailsRes = await fetch(detailsUrl);
              let website = "";
              let phone = "";
              let placeCountry = country || "Unknown";

              if (detailsRes.ok) {
                const detailsData = await detailsRes.json();
                if (detailsData.result) {
                  const r = detailsData.result;
                  website = r.website || "";
                  phone = r.international_phone_number || "";
                  placeCountry = extractCountryFromComponents(r.address_components) || placeCountry;
                }
              }

              allPlaces.push({
                name: item.name || "",
                address: item.formatted_address || "",
                website,
                phone,
                country: placeCountry,
                source: "Google Maps (Legacy)"
              });
            }
          }
        }
      }
    } catch (err) {
      console.error(`[Google Maps] Place search error for "${query}":`, err.message);
    }
    await sleep(200);
    if (allPlaces.length >= maxResults) break;
  }

  return allPlaces;
}

/**
 * Searches places via OpenStreetMap Nominatim API (100% Free & Card-Free)
 */
async function searchOpenStreetMap(product, city, country, maxResults = 15) {
  console.log(`[OpenStreetMap] Querying Nominatim for local businesses...`);
  const location = `${city} ${country}`.trim();
  
  const searchQueries = [
    `${product} in ${location}`,
    `gift shop in ${location}`,
    `wholesale in ${location}`,
    `importer in ${location}`
  ];

  const allPlaces = [];
  const seenNames = new Set();

  for (const q of searchQueries) {
    try {
      const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&addressdetails=1&extratags=1&limit=${Math.min(maxResults, 10)}`;
      
      const response = await fetch(url, {
        headers: {
          "User-Agent": "ExportConnect/1.0 (swarachaudhari01@gmail.com)"
        }
      });

      if (response.ok) {
        const data = await response.json();
        if (Array.isArray(data)) {
          for (const item of data) {
            const name = item.name || item.address?.shop || item.address?.amenity || "";
            if (!name || name.length < 3) continue;
            
            const normalizedName = normalizeCompanyKey(name);
            if (seenNames.has(normalizedName)) continue;
            seenNames.add(normalizedName);

            const road = item.address?.road || "";
            const postcode = item.address?.postcode || "";
            const itemCity = item.address?.city || item.address?.town || item.address?.suburb || city || "";
            const itemCountry = item.address?.country || country || "Unknown";
            const address = [road, itemCity, postcode, itemCountry].filter(Boolean).join(", ");

            let website = item.extratags?.website || item.extratags?.["contact:website"] || "";
            let phone = item.extratags?.phone || item.extratags?.["contact:phone"] || "";

            allPlaces.push({
              name,
              address,
              website,
              phone,
              country: itemCountry,
              source: "OpenStreetMap"
            });
          }
        }
      }
    } catch (err) {
      console.error(`[OpenStreetMap] Error for query "${q}":`, err.message);
    }
    
    await sleep(1000); // Nominatim maximum rate compliance
    if (allPlaces.length >= maxResults) break;
  }

  // Lookup websites for OSM results without website using organic search engine
  console.log(`[OpenStreetMap] Found ${allPlaces.length} places. Looking up websites...`);
  for (let i = 0; i < Math.min(allPlaces.length, 5); i++) {
    const place = allPlaces[i];
    if (!place.website) {
      try {
        const searchQuery = `"${place.name}" "${city}" website`;
        const searchResults = await searchSearchEngine(searchQuery, 1);
        if (searchResults && searchResults.length > 0) {
          const matchedUrl = searchResults[0].url;
          if (matchedUrl && !matchedUrl.includes("yelp.com") && !matchedUrl.includes("facebook.com")) {
            console.log(`[OpenStreetMap] Discovered website for ${place.name}: ${matchedUrl}`);
            place.website = matchedUrl;
          }
        }
      } catch (err) {
        // Ignore lookup error
      }
      await sleep(200);
    }
  }

  return allPlaces;
}

// --- ORCHESTRATION ---

async function searchGoogle(query, maxResults = 8) {
  return await searchSearchEngine(query, maxResults);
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
    website: website || "",
    country: country || "Unknown",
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
  const searchResults = await searchSearchEngine(query, 8);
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
  city = "",
  platforms = PLATFORMS,
  existingEmails = new Set(),
  existingCompanies = new Set(),
}) {
  if (!product || !product.trim()) {
    throw new Error("Product search term is required");
  }

  const selectedPlatforms = platforms.length ? platforms : PLATFORMS;
  const emailSet = new Set([...existingEmails].map((e) => e.toLowerCase()));
  const companySet = new Set([...existingCompanies].map((c) => normalizeCompanyKey(c)));
  const allResults = [];

  // --- 1. LOCAL MAPS BUSINESS SEARCH ---
  let physicalPlaces = [];
  const mapsApiKey = process.env.GOOGLE_MAPS_API_KEY || process.env.PLACES_API_KEY;
  if (mapsApiKey) {
    console.log("[Discover] Querying Google Maps Places API...");
    try {
      physicalPlaces = await searchGooglePlaces(product.trim(), city.trim(), country.trim(), 10);
    } catch (err) {
      console.error("[Discover] Google Places API error:", err.message);
    }
  } else {
    console.log("[Discover] Using FREE OpenStreetMap local discovery...");
    try {
      physicalPlaces = await searchOpenStreetMap(product.trim(), city.trim(), country.trim(), 10);
    } catch (err) {
      console.error("[Discover] OpenStreetMap local search error:", err.message);
    }
  }

  // Convert map locations to buyer leads
  for (const place of physicalPlaces) {
    let emails = [];
    if (place.website) {
      try {
        const crawledLeads = await extractLeadsFromPage({ url: place.website, title: place.name }, place.source, product.trim(), place.country);
        emails = crawledLeads.map(l => l.email).filter(Boolean);
      } catch (err) {
        console.log(`[Discover] Website crawl failed for ${place.website}: ${err.message}`);
      }
    }

    if (emails.length === 0 && place.website) {
      const domain = normalizeWebsite(place.website);
      emails = ["info", "sales", "contact", "office"].map(role => `${role}@${domain}`);
    }

    const primaryEmail = emails[0] || "";
    const lead = buildLead({
      companyName: place.name,
      email: primaryEmail,
      designation: primaryEmail ? scoreEmail(primaryEmail).designation : "Importer / Buyer",
      website: place.website,
      country: place.country,
      sourcePlatform: place.source,
      product: product.trim(),
      hasEmail: Boolean(primaryEmail),
    });

    if (lead && !isDuplicateLead(lead, emailSet, companySet, allResults)) {
      registerLead(lead, emailSet, companySet);
      allResults.push(lead);
    }
  }

  // --- 2. ORGANIC WEB / LINKEDIN SEARCH (RUNNING SIMULTANEOUSLY) ---
  console.log("[Discover] Querying search engines for organic web/LinkedIn leads simultaneously...");
  const queries = buildPlatformQueries(product.trim(), country.trim(), city.trim());
  
  for (const platform of selectedPlatforms) {
    const queriesToRun = [queries[platform]].filter(Boolean);

    if (platform === "Trade Portal") {
      queriesToRun.push(...getExtraTradeQueries(product.trim(), country.trim(), city.trim()));
    }

    if (platform === "Google Search" && city.trim()) {
      queriesToRun.push(...getExtraCityQueries(product.trim(), city.trim()));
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
      } catch (err) {
        console.error(`[Discover] Error in platform "${platform}" query "${query}":`, err.message);
      }

      await randomDelay(1500, 3000);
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

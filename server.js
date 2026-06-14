require("dotenv").config();

const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const csv = require("csv-parser");
const multer = require("multer");
const session = require("express-session");
const { google } = require("googleapis");
const oauth2Client = require("./config/gmail");
const discoverBuyers = require("./discoverBuyers");

const app = express();
const port = process.env.PORT || 3000;

// Middleware
app.use(express.json());
app.use(
  session({
    secret: process.env.SESSION_SECRET || "export-dashboard-secret-key-2026",
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 24 * 60 * 60 * 1000 }, // 24 hours
  })
);

// Serve static files (landing, login pages)
app.use(express.static(path.join(__dirname, "public")));

// Multer for file uploads
const upload = multer({ dest: "uploads/" });

const gmail = google.gmail({
  version: "v1",
  auth: oauth2Client,
});

// --- Auth Middleware ---
function requireAuth(req, res, next) {
  if (req.session && req.session.authenticated) {
    return next();
  }
  return res.status(401).json({ success: false, error: "Unauthorized" });
}

// --- User Auth Helpers ---
const USERS_FILE = path.join(__dirname, "data/users.json");

function readUsers() {
  try {
    if (!fs.existsSync(USERS_FILE)) {
      fs.writeFileSync(USERS_FILE, "[]");
      return [];
    }
    return JSON.parse(fs.readFileSync(USERS_FILE, "utf8"));
  } catch {
    return [];
  }
}

function writeUsers(users) {
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(":");
  const testHash = crypto.scryptSync(password, salt, 64).toString("hex");
  return hash === testHash;
}

function findUserByEmail(email) {
  return readUsers().find(
    (u) => u.email.trim().toLowerCase() === email.trim().toLowerCase()
  );
}

function isValidEmail(email) {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

function authenticateUser(email, password) {
  const adminEmail = process.env.ADMIN_EMAIL || "admin@export.com";
  const adminPassword = process.env.ADMIN_PASSWORD || "admin123";

  if (email === adminEmail && password === adminPassword) {
    return { email: adminEmail, name: "Admin" };
  }

  const user = findUserByEmail(email);
  if (user && verifyPassword(password, user.password)) {
    return { email: user.email, name: user.name };
  }

  return null;
}

// --- Auth Routes ---
app.post("/api/signup", (req, res) => {
  const { name, email, password, confirmPassword } = req.body;

  if (!name || !email || !password) {
    return res.status(400).json({
      success: false,
      error: "Name, email, and password are required",
    });
  }

  if (!isValidEmail(email)) {
    return res.status(400).json({ success: false, error: "Invalid email format" });
  }

  if (password.length < 6) {
    return res.status(400).json({
      success: false,
      error: "Password must be at least 6 characters",
    });
  }

  if (confirmPassword !== undefined && password !== confirmPassword) {
    return res.status(400).json({
      success: false,
      error: "Passwords do not match",
    });
  }

  const adminEmail = process.env.ADMIN_EMAIL || "admin@export.com";
  if (email.trim().toLowerCase() === adminEmail.toLowerCase()) {
    return res.status(409).json({
      success: false,
      error: "This email is already registered",
    });
  }

  if (findUserByEmail(email)) {
    return res.status(409).json({
      success: false,
      error: "An account with this email already exists",
    });
  }

  const users = readUsers();
  users.push({
    name: name.trim(),
    email: email.trim().toLowerCase(),
    password: hashPassword(password),
    createdAt: new Date().toISOString(),
  });
  writeUsers(users);

  req.session.authenticated = true;
  req.session.userEmail = email.trim().toLowerCase();
  req.session.userName = name.trim();

  return res.json({ success: true, message: "Account created successfully" });
});

app.post("/api/login", (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({
      success: false,
      error: "Email and password are required",
    });
  }

  const user = authenticateUser(email, password);

  if (user) {
    req.session.authenticated = true;
    req.session.userEmail = user.email;
    req.session.userName = user.name;
    return res.json({ success: true, message: "Login successful" });
  }

  return res.status(401).json({ success: false, error: "Invalid credentials" });
});

app.post("/api/logout", (req, res) => {
  req.session.destroy();
  res.json({ success: true, message: "Logged out" });
});

app.get("/api/auth/check", (req, res) => {
  if (req.session && req.session.authenticated) {
    return res.json({
      success: true,
      authenticated: true,
      email: req.session.userEmail,
      name: req.session.userName,
    });
  }
  return res.json({ success: false, authenticated: false });
});

// Function to read buyers from CSV
function readBuyers() {
  return new Promise((resolve, reject) => {
    const buyers = [];
    if (!fs.existsSync(path.join(__dirname, "data/buyers.csv"))) {
      return resolve([]);
    }
    fs.createReadStream(path.join(__dirname, "data/buyers.csv"))
      .pipe(csv())
      .on("data", (row) => {
        buyers.push({
          companyName: row["Company Name"] || "",
          contactPerson: row["Contact Person"] || "",
          designation: row["Designation"] || "",
          email: row["Email Address"] || "",
          website: row["Website"] || "",
          country: row["Country"] || "",
          sourcePlatform: row["Source Platform"] || "",
          productsInterestedIn: row["Products Interested In"] || "",
          createdBy: row["Created By"] || "",
        });
      })
      .on("end", () => {
        resolve(buyers);
      })
      .on("error", (error) => {
        reject(error);
      });
  });
}

// Function to add a buyer to the CSV with all fields
function addBuyerToCSV(buyer, createdBy = "") {
  const csvLine = `\n"${buyer.companyName || ""}","${buyer.contactPerson || ""}","${buyer.designation || ""}","${buyer.email || ""}","${buyer.website || ""}","${buyer.country || ""}","${buyer.sourcePlatform || ""}","${buyer.productsInterestedIn || ""}","${createdBy || ""}"`;
  fs.appendFileSync(path.join(__dirname, "data/buyers.csv"), csvLine);
}

function normalizeProductTerm(term) {
  return (term || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function productsMatch(stored, search) {
  const a = normalizeProductTerm(stored);
  const b = normalizeProductTerm(search);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  if (a.endsWith("s") && a.slice(0, -1) === b) return true;
  if (b.endsWith("s") && b.slice(0, -1) === a) return true;
  return false;
}

function parseProductList(value) {
  return (value || "")
    .split(/[|,]/)
    .map((p) => p.trim())
    .filter(Boolean);
}

function buyerMatchesProduct(buyer, product) {
  if (!product || !product.trim()) return false;

  const search = normalizeProductTerm(product);
  const interested = (buyer.productsInterestedIn || "").trim();

  if (!interested) return false;

  return parseProductList(interested).some((p) => productsMatch(p, search));
}

function buyerMatchesCountry(buyer, country) {
  if (!country || !country.trim()) return true;

  const search = country.trim().toLowerCase();
  const buyerCountry = (buyer.country || "").trim().toLowerCase();
  if (!buyerCountry) return true;

  const aliases = {
    usa: ["usa", "us", "united states", "america"],
    uk: ["uk", "united kingdom", "great britain"],
    uae: ["uae", "united arab emirates"],
  };

  for (const group of Object.values(aliases)) {
    if (group.includes(search) && group.includes(buyerCountry)) return true;
  }

  return (
    buyerCountry === search ||
    buyerCountry.includes(search) ||
    search.includes(buyerCountry)
  );
}

function leadDedupeKey(lead) {
  if (lead.email) return `email:${lead.email.trim().toLowerCase()}`;
  return `company:${discoverBuyers.normalizeCompanyKey(lead.companyName)}`;
}

function mapDirectoryBuyerToLead(buyer, product) {
  return {
    companyName: buyer.companyName,
    contactPerson: buyer.contactPerson || "",
    designation: buyer.designation || "Buyer",
    email: buyer.email || "",
    website: buyer.website || "",
    country: buyer.country || "",
    sourcePlatform: "Buyer Directory",
    productsInterestedIn: buyer.productsInterestedIn || product,
    hasEmail: Boolean(buyer.email),
    needsEmail: !buyer.email,
    inDirectory: true,
  };
}

function filterBuyersByProduct(buyers, product) {
  if (!product || !product.trim()) return [];
  return buyers.filter((buyer) => buyerMatchesProduct(buyer, product));
}

// Function to check for duplicate emails
async function hasDuplicateEmail(email, userEmail) {
  const buyers = await readBuyers();
  return buyers.some(b => 
    b.email.trim().toLowerCase() === email.trim().toLowerCase() &&
    b.createdBy.trim().toLowerCase() === userEmail.trim().toLowerCase()
  );
}

// Function to remove a buyer from the CSV
async function removeBuyerFromCSV(emailToRemove, userEmail) {
  const buyers = await readBuyers();
  const updatedBuyers = buyers.filter(b => 
    !(b.email.trim().toLowerCase() === emailToRemove.trim().toLowerCase() &&
      b.createdBy.trim().toLowerCase() === userEmail.trim().toLowerCase())
  );
  
  // Re-write the CSV
  const header = "Company Name,Contact Person,Designation,Email Address,Website,Country,Source Platform,Products Interested In,Created By";
  const rows = updatedBuyers.map(b => 
    `"${b.companyName || ""}","${b.contactPerson || ""}","${b.designation || ""}","${b.email || ""}","${b.website || ""}","${b.country || ""}","${b.sourcePlatform || ""}","${b.productsInterestedIn || ""}","${b.createdBy || ""}"`
  ).join("\n");
  const newCsvContent = `${header}\n${rows}`;
  
  fs.writeFileSync(path.join(__dirname, "data/buyers.csv"), newCsvContent);
}

function getMimeType(filename) {
  const ext = path.extname(filename).toLowerCase();
  const mimeTypes = {
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".ppt": "application/vnd.ms-powerpoint",
    ".pdf": "application/pdf",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".xls": "application/vnd.ms-excel",
    ".zip": "application/zip",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".txt": "text/plain",
  };
  return mimeTypes[ext] || "application/octet-stream";
}

function resolveAttachment(req, requireUpload = false) {
  if (req.file) {
    return {
      filePath: req.file.path,
      filename: req.file.originalname,
      cleanup: true,
    };
  }

  if (requireUpload) {
    return null;
  }

  const defaultPath = path.join(__dirname, "presentation.pptx");
  if (!fs.existsSync(defaultPath)) {
    return null;
  }

  return {
    filePath: defaultPath,
    filename: "presentation.pptx",
    cleanup: false,
  };
}

// Function to send email with attachment (supports custom subject/body)
async function sendEmailToRecipient(recipientEmail, recipientName, filePath, customSubject, customBody, attachmentFilename) {
  try {
    const attachment = fs.readFileSync(filePath).toString("base64");
    const filename = attachmentFilename || path.basename(filePath);
    const mimeType = getMimeType(filename);

    const subject = customSubject || "Singing Bowl Presentation";
    const body = customBody || `Dear ${recipientName},\n\nPlease find attached our presentation. We look forward to connecting with you!\n\nBest regards`;

    const boundary = "boundary123";

    const messageParts = [
      `From: ${process.env.EMAIL}`,
      `To: ${recipientEmail}`,
      `Subject: ${subject}`,
      "MIME-Version: 1.0",
      `Content-Type: multipart/mixed; boundary=${boundary}`,
      "",
      `--${boundary}`,
      "Content-Type: text/plain; charset=UTF-8",
      "",
      body,
      "",
      `--${boundary}`,
      `Content-Type: ${mimeType}`,
      `Content-Disposition: attachment; filename="${filename}"`,
      "Content-Transfer-Encoding: base64",
      "",
      attachment,
      "",
      `--${boundary}--`,
    ];

    const message = messageParts.join("\n");

    const encodedMessage = Buffer.from(message)
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");

    const response = await gmail.users.messages.send({
      userId: "me",
      requestBody: {
        raw: encodedMessage,
      },
    });

    return { success: true, email: recipientEmail, name: recipientName };
  } catch (error) {
    return {
      success: false,
      email: recipientEmail,
      name: recipientName,
      error: error.message,
    };
  }
}

// --- Protected API Routes (require auth) ---

// Route: Get all buyers (optional ?product= filter)
app.get("/api/buyers", requireAuth, async (req, res) => {
  try {
    const allBuyers = await readBuyers();
    const userEmail = (req.session.userEmail || "").trim().toLowerCase();
    
    // Filter by currently logged-in user
    const userBuyers = allBuyers.filter((b) => b.createdBy && b.createdBy.trim().toLowerCase() === userEmail);
    
    const product = (req.query.product || "").trim();
    const buyers = product ? filterBuyersByProduct(userBuyers, product) : userBuyers;

    res.json({
      success: true,
      count: buyers.length,
      buyers,
      product: product || null,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Route: Add a new buyer
app.post("/api/buyers", requireAuth, async (req, res) => {
  try {
    const { companyName, contactPerson, designation, email, website, country, sourcePlatform, productsInterestedIn } = req.body;
    const userEmail = (req.session.userEmail || "").trim();

    // Validate required fields
    if (!email || !companyName) {
      return res.status(400).json({
        success: false,
        error: "Company Name and Email Address are required",
      });
    }

    // Validate email format
    if (!isValidEmail(email)) {
      return res.status(400).json({
        success: false,
        error: "Invalid email format",
      });
    }

    // Check for duplicate email
    if (await hasDuplicateEmail(email, userEmail)) {
      return res.status(409).json({
        success: false,
        error: "A buyer with this email already exists (duplicate email)",
      });
    }

    addBuyerToCSV({ 
      companyName: companyName || "", 
      contactPerson: contactPerson || "", 
      designation: designation || "", 
      email: email || "", 
      website: website || "", 
      country: country || "", 
      sourcePlatform: sourcePlatform || "",
      productsInterestedIn: productsInterestedIn || ""
    }, userEmail);

    res.json({
      success: true,
      message: `Buyer ${companyName} added successfully`,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Route: Remove a buyer
app.delete("/api/buyers/:email", requireAuth, async (req, res) => {
  try {
    const targetEmail = req.params.email;
    const userEmail = (req.session.userEmail || "").trim();
    const existingBuyers = await readBuyers();
    
    const hasBuyer = existingBuyers.some(
      (b) => b.email.trim().toLowerCase() === targetEmail.trim().toLowerCase() &&
             b.createdBy.trim().toLowerCase() === userEmail.toLowerCase()
    );

    if (!hasBuyer) {
      return res.status(404).json({
        success: false,
        error: "Buyer not found",
      });
    }

    await removeBuyerFromCSV(targetEmail, userEmail);

    res.json({
      success: true,
      message: `Buyer removed successfully`,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Route: Discover buyers via web search
app.post("/api/discover/search", requireAuth, async (req, res) => {
  try {
    const { product, country, city, platforms } = req.body;

    if (!product || !product.trim()) {
      return res.status(400).json({
        success: false,
        error: "Product search term is required",
      });
    }

    const userEmail = (req.session.userEmail || "").trim().toLowerCase();
    const existingBuyers = await readBuyers();
    const userBuyers = existingBuyers.filter((b) => b.createdBy && b.createdBy.trim().toLowerCase() === userEmail);
    const existingEmails = new Set(
      userBuyers.map((b) => b.email.trim().toLowerCase()).filter(Boolean)
    );
    const existingCompanies = new Set(
      userBuyers
        .map((b) => discoverBuyers.normalizeCompanyKey(b.companyName))
        .filter(Boolean)
    );

    const webResults = await discoverBuyers.search({
      product: product.trim(),
      country: (country || "").trim(),
      city: (city || "").trim(),
      platforms: platforms || discoverBuyers.PLATFORMS,
      existingEmails,
      existingCompanies,
    });

    console.log(`[Discover] Product: "${product}" — Web results: ${webResults.length}`);

    const merged = [];
    const seen = new Set();

    for (const lead of webResults) {
      if (!lead.email || !lead.email.trim()) continue;
      const key = leadDedupeKey(lead);
      if (!key || key === "company:" || seen.has(key)) continue;
      seen.add(key);
      merged.push({ ...lead, inDirectory: false });
    }

    res.json({
      success: true,
      count: merged.length,
      directoryCount: 0,
      newCount: merged.length,
      results: merged,
      message:
        merged.length > 0
          ? `Found ${merged.length} match${merged.length === 1 ? "" : "es"} from real-time search`
          : "No buyers found. Try a different product or country.",
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Route: Import discovered buyers into directory
app.post("/api/discover/import", requireAuth, async (req, res) => {
  try {
    const { buyers } = req.body;
    const userEmail = (req.session.userEmail || "").trim();

    if (!Array.isArray(buyers) || buyers.length === 0) {
      return res.status(400).json({
        success: false,
        error: "No buyers to import",
      });
    }

    let added = 0;
    let skipped = 0;
    const errors = [];
    const existingBuyers = await readBuyers();
    const existingCompanyKeys = new Set(
      existingBuyers
        .filter((b) => b.createdBy && b.createdBy.toLowerCase() === userEmail.toLowerCase())
        .map((b) => discoverBuyers.normalizeCompanyKey(b.companyName))
        .filter(Boolean)
    );

    for (const buyer of buyers) {
      const email = (buyer.email || "").trim();
      const companyName = (buyer.companyName || "").trim();

      if (!companyName) {
        skipped++;
        errors.push("Skipped record missing company name");
        continue;
      }

      if (email && !isValidEmail(email)) {
        skipped++;
        errors.push(`Invalid email: ${email}`);
        continue;
      }

      if (email && (await hasDuplicateEmail(email, userEmail))) {
        skipped++;
        continue;
      }

      const companyKey = discoverBuyers.normalizeCompanyKey(companyName);
      if (existingCompanyKeys.has(companyKey)) {
        skipped++;
        continue;
      }

      addBuyerToCSV({
        companyName,
        contactPerson: buyer.contactPerson || "",
        designation: buyer.designation || "",
        email,
        website: buyer.website || "",
        country: buyer.country || "",
        sourcePlatform: buyer.sourcePlatform || "",
        productsInterestedIn: buyer.productsInterestedIn || "",
      }, userEmail);
      existingCompanyKeys.add(companyKey);
      added++;
    }

    res.json({
      success: true,
      added,
      skipped,
      message: `Added ${added} buyer${added === 1 ? "" : "s"} to directory${skipped ? `, skipped ${skipped} duplicate/invalid` : ""}`,
      errors: errors.slice(0, 5),
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Route: Export discovered buyers as CSV
app.post("/api/discover/export", requireAuth, (req, res) => {
  try {
    const { buyers } = req.body;

    if (!Array.isArray(buyers) || buyers.length === 0) {
      return res.status(400).json({
        success: false,
        error: "No buyers to export",
      });
    }

    const csvContent = discoverBuyers.resultsToCSV(buyers);
    const filename = `discovered-buyers-${Date.now()}.csv`;

    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(csvContent);
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Route: Send email to all buyers for a specific product
app.post("/api/send-all", requireAuth, upload.single("file"), async (req, res) => {
  try {
    const { subject, body, product } = req.body || {};
    const attachment = resolveAttachment(req, false);

    if (!product || !product.trim()) {
      return res.status(400).json({
        success: false,
        error: "Product is required. Emails are only sent to buyers interested in that product.",
      });
    }

    if (!attachment) {
      return res.status(400).json({
        success: false,
        error: "Please upload a file or ensure presentation.pptx exists on the server",
      });
    }

    const userEmail = (req.session.userEmail || "").trim().toLowerCase();
    const allBuyers = await readBuyers();
    const userBuyers = allBuyers.filter((b) => b.createdBy && b.createdBy.trim().toLowerCase() === userEmail);
    const buyers = filterBuyersByProduct(userBuyers, product);

    if (buyers.length === 0) {
      if (attachment.cleanup && fs.existsSync(attachment.filePath)) {
        fs.unlinkSync(attachment.filePath);
      }
      return res.status(404).json({
        success: false,
        error: `No buyers found interested in "${product}". Discover or add buyers for this product first.`,
      });
    }

    const results = [];

    for (const buyer of buyers) {
      const personalBody = body
        ? body.replace(/\{name\}/gi, buyer.contactPerson || buyer.companyName).replace(/\{company\}/gi, buyer.companyName || "")
        : undefined;
      const result = await sendEmailToRecipient(
        buyer.email,
        buyer.contactPerson || buyer.companyName,
        attachment.filePath,
        subject,
        personalBody,
        attachment.filename
      );
      results.push(result);
    }

    if (attachment.cleanup && fs.existsSync(attachment.filePath)) {
      fs.unlinkSync(attachment.filePath);
    }

    const successCount = results.filter((r) => r.success).length;
    res.json({
      success: true,
      totalSent: successCount,
      totalFailed: results.length - successCount,
      totalMatched: buyers.length,
      product: product.trim(),
      details: results,
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Route: Send email to a specific buyer (with optional custom subject/body and file upload)
app.post("/api/send/:email", requireAuth, upload.single("file"), async (req, res) => {
  try {
    const targetEmail = req.params.email;
    const { subject, body, product } = req.body || {};
    const attachment = resolveAttachment(req, false);

    if (!attachment) {
      return res.status(400).json({
        success: false,
        error: "Please upload a file or ensure presentation.pptx exists on the server",
      });
    }

    const userEmail = (req.session.userEmail || "").trim().toLowerCase();
    const buyers = await readBuyers();
    const buyer = buyers.find((b) => b.email.toLowerCase() === targetEmail.toLowerCase() && b.createdBy && b.createdBy.trim().toLowerCase() === userEmail);

    if (!buyer) {
      if (attachment.cleanup && fs.existsSync(attachment.filePath)) {
        fs.unlinkSync(attachment.filePath);
      }
      return res.status(404).json({
        success: false,
        error: `Buyer with email ${targetEmail} not found`,
      });
    }

    if (product && product.trim() && !buyerMatchesProduct(buyer, product)) {
      if (attachment.cleanup && fs.existsSync(attachment.filePath)) {
        fs.unlinkSync(attachment.filePath);
      }
      return res.status(400).json({
        success: false,
        error: `This buyer is not tagged for "${product}". Emails can only be sent to matching product buyers.`,
      });
    }

    const personalBody = body
      ? body.replace(/\{name\}/gi, buyer.contactPerson || buyer.companyName).replace(/\{company\}/gi, buyer.companyName || "")
      : undefined;

    const result = await sendEmailToRecipient(
      buyer.email,
      buyer.contactPerson || buyer.companyName,
      attachment.filePath,
      subject,
      personalBody,
      attachment.filename
    );

    if (attachment.cleanup && fs.existsSync(attachment.filePath)) {
      fs.unlinkSync(attachment.filePath);
    }

    if (result.success) {
      res.json({
        success: true,
        message: `Email sent successfully to ${buyer.contactPerson || buyer.companyName}`,
        product: product?.trim() || null,
      });
    } else {
      res.status(500).json({
        success: false,
        error: result.error,
      });
    }
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Route: Send email with uploaded file
app.post("/api/send-with-file", requireAuth, upload.single("file"), async (req, res) => {
  try {
    const { email } = req.body;
    const filePath = req.file.path;

    if (!email) {
      return res.status(400).json({ success: false, error: "Email required" });
    }

    if (!filePath) {
      return res.status(400).json({ success: false, error: "File required" });
    }

    const userEmail = (req.session.userEmail || "").trim().toLowerCase();
    const buyers = await readBuyers();
    const buyer = buyers.find((b) => b.email.toLowerCase() === email.toLowerCase() && b.createdBy && b.createdBy.trim().toLowerCase() === userEmail);

    if (!buyer) {
      fs.unlinkSync(filePath); // Clean up uploaded file
      return res.status(404).json({
        success: false,
        error: `Buyer with email ${email} not found`,
      });
    }

    const { subject, body } = req.body;
    const personalBody = body
      ? body.replace(/\{name\}/gi, buyer.contactPerson || buyer.companyName).replace(/\{company\}/gi, buyer.companyName || "")
      : undefined;

    const result = await sendEmailToRecipient(
      buyer.email,
      buyer.contactPerson || buyer.companyName,
      filePath,
      subject,
      personalBody,
      req.file.originalname
    );

    fs.unlinkSync(filePath);

    if (result.success) {
      res.json({
        success: true,
        message: `Email sent successfully to ${buyer.contactPerson || buyer.companyName}`,
      });
    } else {
      res.status(500).json({
        success: false,
        error: result.error,
      });
    }
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Route: Combined discover + send email (bypasses CSV entirely)
app.post("/api/discover/search-and-email", requireAuth, upload.single("file"), async (req, res) => {
  try {
    const { product, city, country, subject, body } = req.body;

    if (!product || !product.trim()) {
      return res.status(400).json({ success: false, error: "Product is required" });
    }

    if (!city && !country) {
      return res.status(400).json({ success: false, error: "City or country is required" });
    }

    const attachment = resolveAttachment(req, false);
    if (!attachment) {
      return res.status(400).json({
        success: false,
        error: "Please upload a file to attach",
      });
    }

    // Step 1: Discover buyers
    console.log(`[Discover+Email] Searching for "${product}" in ${city || country}...`);
    const webResults = await discoverBuyers.search({
      product: product.trim(),
      country: (country || "").trim(),
      city: (city || "").trim(),
      platforms: discoverBuyers.PLATFORMS,
      existingEmails: new Set(),
      existingCompanies: new Set(),
    });

    const withEmail = webResults.filter((r) => r.email && r.hasEmail);
    console.log(`[Discover+Email] Found ${webResults.length} leads, ${withEmail.length} with email`);

    if (withEmail.length === 0) {
      if (attachment.cleanup && fs.existsSync(attachment.filePath)) fs.unlinkSync(attachment.filePath);
      return res.json({
        success: true,
        totalDiscovered: webResults.length,
        totalWithEmail: 0,
        totalSent: 0,
        totalFailed: 0,
        results: webResults,
        emailResults: [],
        message: webResults.length > 0
          ? `Found ${webResults.length} leads but none had discoverable email addresses. Try a different search.`
          : "No buyers found for this search. Try different terms.",
      });
    }

    // Step 2: Send emails to all discovered contacts with email
    const emailResults = [];
    for (const buyer of withEmail) {
      const personalBody = body
        ? body.replace(/\{name\}/gi, buyer.contactPerson || buyer.companyName).replace(/\{company\}/gi, buyer.companyName || "")
        : `Dear ${buyer.contactPerson || buyer.companyName},\n\nPlease find attached our presentation for ${product}. We look forward to connecting with you!\n\nBest regards`;

      const result = await sendEmailToRecipient(
        buyer.email,
        buyer.contactPerson || buyer.companyName,
        attachment.filePath,
        subject || `${product} - Business Inquiry`,
        personalBody,
        attachment.filename
      );
      emailResults.push({ ...result, companyName: buyer.companyName });
    }

    if (attachment.cleanup && fs.existsSync(attachment.filePath)) fs.unlinkSync(attachment.filePath);

    const successCount = emailResults.filter((r) => r.success).length;
    res.json({
      success: true,
      totalDiscovered: webResults.length,
      totalWithEmail: withEmail.length,
      totalSent: successCount,
      totalFailed: emailResults.length - successCount,
      results: webResults,
      emailResults,
      message: `Discovered ${webResults.length} leads, sent ${successCount} emails successfully`,
    });
  } catch (error) {
    console.error("[Discover+Email] Error:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Health check route
app.get("/health", (req, res) => {
  res.json({ status: "Server is running" });
});

// Start server
app.listen(port, () => {
  console.log(`Export API Server running on http://localhost:${port}`);
  console.log(`Health check: http://localhost:${port}/health`);
  console.log(`Discover buyers: POST http://localhost:${port}/api/discover/search`);
  console.log(`Get buyers: http://localhost:${port}/api/buyers`);
  console.log(`Send to all: POST http://localhost:${port}/api/send-all`);
  console.log(`Send to specific: POST http://localhost:${port}/api/send/:email`);
});

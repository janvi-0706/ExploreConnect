# ExportConnect

**ExportConnect** is a modern, AI-powered lead-generation and outreach platform designed for exporters. Discover international local shops, importers, and wholesalers, manage your buyer directories securely under fully isolated user accounts, and launch target outreach campaigns with Gmail OAuth2 integration.

---

## 📁 Cleaned Project Structure

The codebase has been streamlined for maximum efficiency and clarity. Unnecessary drafts and redundant modules have been removed.

```
ExportConnect/
├── config/
│   └── [gmail.js](file:///Users/janvishah/Desktop/new/ExportConnect/config/gmail.js)                  # Gmail OAuth2 client initialization
├── data/
│   ├── [buyers.csv](file:///Users/janvishah/Desktop/new/ExportConnect/data/buyers.csv)               # CSV database for buyer directory
│   └── [users.json](file:///Users/janvishah/Desktop/new/ExportConnect/data/users.json)               # JSON file storing registered user credentials
├── public/
│   ├── index.html               # Main landing page
│   ├── login.html               # User Login UI
│   ├── signup.html              # User Registration UI
│   ├── dashboard.html           # Main user dashboard interface
│   ├── discover.html            # Buyer Discovery interface
│   ├── discover.js              # Frontend logic for query execution and rendering
│   ├── buyers.html              # Directory Management UI
│   ├── emails.html              # Gmail outreach campaign launcher
│   ├── script.js                # Shared dashboard & auth client handler
│   └── style.css                # Global dashboard styling sheet
├── uploads/                     # Temporary directory for uploaded campaign attachments
├── [discoverBuyers.js](file:///Users/janvishah/Desktop/new/ExportConnect/discoverBuyers.js)          # Core discovery orchestrator (OSM, Serper, SearxNG, Fallbacks)
├── [server.js](file:///Users/janvishah/Desktop/new/ExportConnect/server.js)                  # Backend Express application entry point (Auth, CSV logic, API router)
├── [presentation.pptx](file:///Users/janvishah/Desktop/new/ExportConnect/presentation.pptx)          # Default presentation slides used for attachment outreach
├── .env                         # Server environment configuration variables
├── .env.example                 # Example configuration file template
├── package.json                 # Node.js dependencies list
└── README.md                    # This codebase documentation
```

---

## 🛠️ Tech Stack & Dependencies

- **Runtime**: Node.js (>= 14.0.0)
- **Framework**: Express.js
- **Discovery**: OpenStreetMap (Nominatim API), Serper.dev, public SearxNG engines, Cheerio parser
- **Emails**: Google API Client (`googleapis`) for OAuth2-authenticated Gmail sending
- **Persistence**: File-based storage ([data/buyers.csv](file:///Users/janvishah/Desktop/new/ExportConnect/data/buyers.csv) and [data/users.json](file:///Users/janvishah/Desktop/new/ExportConnect/data/users.json))
- **File Uploads**: Multer middleware

---

## ⚙️ Backend Architecture & Components

Below is the high-level architecture diagram detailing the workflow between client interface, backend server, database layers, and external service components:

```mermaid
graph TD
    classDef client fill:#f9f,stroke:#333,stroke-width:2px;
    classDef server fill:#bbf,stroke:#333,stroke-width:2px;
    classDef db fill:#bfb,stroke:#333,stroke-width:2px;
    classDef external fill:#fbb,stroke:#333,stroke-width:2px;

    Client["Frontend Client (Browser)<br/>• index.html / discover.html / buyers.html<br/>• discover.js / script.js"]:::client

    subgraph Backend_App["Express.js Backend Application"]
        Server["Server Entrypoint (server.js)<br/>• Auth / Session Verification<br/>• Protected Route Isolation<br/>• CSV Database CRUD Helper"]:::server
        GmailConfig["Gmail Client (config/gmail.js)<br/>• OAuth2 Credentials"]:::server
        DiscoverOrch["Discover Orchestrator (discoverBuyers.js)<br/>• Simultaneous Queries<br/>• Page Crawler (Cheerio)<br/>• Email Scraper & Filter"]:::server
    end

    subgraph Data_Storage["File-Based Storage"]
        UsersDB["Users DB (data/users.json)<br/>• Encrypted user accounts"]:::db
        BuyersCSV["Buyers DB (data/buyers.csv)<br/>• Isolated by 'Created By' column"]:::db
    end

    subgraph External_APIs["External Services"]
        OSM["OpenStreetMap API<br/>• Nominatim local search"]:::external
        Serper["Serper.dev API / SearxNG<br/>• Organic search queries"]:::external
        GmailAPI["Google Gmail API<br/>• Bulk email sending"]:::external
    end

    Client -->|API Requests with Cookie| Server
    Server -->|Read/Write Credentials| UsersDB
    Server -->|Read/Write Isolated Buyers| BuyersCSV
    Server -->|Orchestrate Search| DiscoverOrch
    Server -->|Build MIME Email Payload| GmailConfig
    
    DiscoverOrch -->|Local Shop Lookup| OSM
    DiscoverOrch -->|Organic Site Lookup| Serper
    DiscoverOrch -->|Fetch Contact Emails| External_APIs
    GmailConfig -->|Send Outbound Emails| GmailAPI
```

### 1. Web Application Entry Point: [server.js](file:///Users/janvishah/Desktop/new/ExportConnect/server.js)
The main Express app orchestrates standard middleware, API routes, data persistence helpers, and authentication controls.

#### Security & Authentication
- **User Passwords**: Securely hashed with `crypto.scryptSync()` containing a unique cryptographic salt per user.
- **Sessions**: Session state is preserved with `express-session` cookies.
- **Authorization**: The `requireAuth` middleware restricts access to all protected api endpoints (e.g. `/api/buyers`, `/api/discover/*`, `/api/send/*`).

#### Multi-Tenant Buyer isolation
- To support data isolation, the [data/buyers.csv](file:///Users/janvishah/Desktop/new/ExportConnect/data/buyers.csv) directory database includes a `Created By` column tracking the user session email.
- **CSV Data Access Isolation**:
  - `GET /api/buyers` returns ONLY the records imported or manually entered by the currently authenticated user (`b.createdBy === req.session.userEmail`).
  - `POST /api/buyers` validates duplicate emails exclusively against the caller's subset.
  - `DELETE /api/buyers/:email` restricts row removal permissions to the matching `createdBy` record owner.
  - `POST /api/discover/search` filters search duplicates against the active user's directory.
  - `POST /api/discover/import` attributes imported rows to the active user's session email.

---

### 2. Lead Discovery Orchestration: [discoverBuyers.js](file:///Users/janvishah/Desktop/new/ExportConnect/discoverBuyers.js)
Implements a 100% card-free lead search and validation pipeline that runs searches **simultaneously**:

1. **Local Physical Search (OpenStreetMap)**:
   - Queries the Nominatim OSM API for local entities (e.g. wholesale, gift shop) matching the specified product type and location.
   - If a business record lacks a website tag, it dynamically queries organic fallback search pools (`"[shop name]" "[city]" website`) to fetch the target domain.
2. **Organic Web Discovery**:
   - Searches for prospective buyer sites using **Serper.dev** API key (offering 2,500 free queries on sign-up) and rotating public **SearxNG** engines.
   - Integrates a DuckDuckGo parser wrapper as a secondary fallback.
3. **Page Crawler & Contact Scraper**:
   - Crawls target company websites to scan for contact details and email patterns using Cheerio.
4. **Result Filtration**:
   - The backend enforces a strict filter to ensure **only leads with successfully extracted email addresses** are returned to the user, preventing dead-ends.

---

### 3. Outbox Integration: [config/gmail.js](file:///Users/janvishah/Desktop/new/ExportConnect/config/gmail.js)
Initializes Google OAuth2 flow using client credentials set in `.env` to build email payloads. Supports:
- Single buyer outreach (`POST /api/send/:email`).
- Bulk campaign blasts (`POST /api/send-all`).
- Direct "Search & Email" combined discovery flow (`POST /api/discover/search-and-email`).
- Custom templates with variable interpolation (e.g., `{name}` -> recipient contact name) and attachments formatted via MIME boundary structures.

---

## ⚡ API Endpoints Reference

### 🔐 Authentication (`/api/auth/` & Core)
* `POST /api/signup` - Register a new account.
* `POST /api/login` - Login to an existing account.
* `POST /api/logout` - Clear user session.
* `GET /api/auth/check` - Fetch current user info.

### 📋 Buyer Directory Operations (`/api/buyers`)
* `GET /api/buyers` - Lists active directory buyers filtered by current user. Supports query filter `?product=X`.
* `POST /api/buyers` - Manually registers a buyer (isolated to current user).
* `DELETE /api/buyers/:email` - Removes a buyer from user's subdirectory.

### 🔍 Lead Discovery (`/api/discover/`)
* `POST /api/discover/search` - Searches OSM, Serper, and SearxNG simultaneously. Returns active leads with valid emails.
* `POST /api/discover/import` - Bulk imports search results to current user's database.
* `POST /api/discover/export` - Exports discovered leads to a download-ready CSV payload.
* `POST /api/discover/search-and-email` - Scrapes leads and immediately queues email outreach to valid targets.

### ✉️ Gmail Outreach (`/api/send`)
* `POST /api/send/:email` - Sends a templated email with attachment to a specific buyer.
* `POST /api/send-all` - Sends a templated email campaign with attachment to all user buyers interested in a specific product.
* `POST /api/send-with-file` - Uploads a custom file and emails it to a specific buyer.

---

## 🚀 Setup & Local Execution

### 1. Prerequisites
- Node.js (v14 or higher)
- NPM

### 2. Configure Environment
Create a `.env` file in the root directory:
```env
PORT=3000
SESSION_SECRET=your_custom_session_secret_key_here
ADMIN_EMAIL=admin@export.com
ADMIN_PASSWORD=admin123

# Gmail OAuth2 credentials
CLIENT_ID=your_google_oauth_client_id
CLIENT_SECRET=your_google_oauth_client_secret
REDIRECT_URI=http://localhost:3000/auth/google/callback
REFRESH_TOKEN=your_oauth_refresh_token
EMAIL=your_sending_gmail_address

# Serper.dev API Key (free Google search alternative)
SERPER_API_KEY=your_serper_api_key
```

### 3. Startup Commands
```bash
# Install dependencies
npm install

# Start development server
npm run dev
```
Navigate to `http://localhost:3000` to access the application.

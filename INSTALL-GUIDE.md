# Agent Dashboard — Installation guide

The app is a simple web page (HTML, CSS, JavaScript) hosted for free on GitHub Pages.
Shopify displays it inside the admin and gives it access to the store's data: no server, no subscription.

Time needed: about 30–45 minutes, one time only.

---

## Step 1 — Put the page on GitHub Pages

1. On github.com, click **New repository**.
   - Repository name: `tableau-agents`
   - Visibility: **Public**
   - Click **Create repository**.
2. On the new repository page, click **uploading an existing file** (or **Add file → Upload files**).
3. Drag in these 4 files: `index.html`, `styles.css`, `app.js`, `demo-data.js`.
   Click **Commit changes**.
4. Go to **Settings → Pages** (left menu).
   - Source: **Deploy from a branch**
   - Branch: **main** and **/ (root)** → **Save**
5. After about one minute, the page is live at:
   `https://voyageaquarelle.github.io/tableau-agents/`
   If you open it outside Shopify, it shows in **demo mode** (fake data). That's normal.

> The code is public, but it contains **no data and no passwords**. Agent data only loads inside the Shopify admin, for a signed-in staff member.

---

## Step 2 — Install the Shopify tool (one time only)

On your computer:

1. Install **Node.js** (version 20 or later): go to nodejs.org and click the **LTS** button.
2. Open **Terminal** (Mac) or **PowerShell** (Windows) and type:
   ```
   npm install -g @shopify/cli
   ```

---

## Step 3 — Create the Shopify app

1. In Terminal:
   ```
   shopify app init --name "Tableau de bord des agents"
   ```
   - When asked for a template, choose **Build an extension-only app** (or **none**).
   - Log in with your Shopify account when the browser opens.
2. Go into the new folder:
   ```
   cd tableau-de-bord-des-agents
   ```
3. Open the `shopify.app.toml` file in that folder and **copy the `client_id` value** (a long string of letters and numbers).
4. Replace that file with the `shopify.app.toml` provided in this package, then edit it:
   - Replace `REMPLACER_PAR_CLIENT_ID` with the `client_id` you copied.
   - (The GitHub address is already filled in: `https://voyageaquarelle.github.io/tableau-agents/`.)
5. Push the configuration to Shopify:
   ```
   shopify app deploy
   ```
   Answer **Yes** when asked to release the new version.

---

## Step 4 — Allow access to customer data

In the Shopify **Dev Dashboard** (dev.shopify.com) → your app → **API access**:

1. **Protected customer data** → **Request access** → select: **Name, Email, Phone, Address** (the app reads and edits agent records).
   Reason: "Internal dashboard for the agency's travel agents."
2. If asked, also request **read_all_orders** (so the app can see annual packages bought more than 60 days ago).

---

## Step 5 — Connect the page to the app

1. On GitHub, open `index.html` and click the **pencil icon** (Edit).
2. Replace `REMPLACER_PAR_CLIENT_ID` with the same `client_id`.
3. Click **Commit changes**.

---

## Step 6 — Install the app on the store

1. Dev Dashboard → your app → **Distribution** → **Custom distribution**.
2. Enter the store's `.myshopify.com` domain (the portal store).
3. Open the generated install link and click **Install**.
4. The app now appears under **Apps** in the Shopify admin. 🎉

---

## Step 7 — Give Nicolas access

Shopify admin → **Settings → Users** (Paramètres → Utilisateurs) → Nicolas → check **Customers**, **Orders** and the **Tableau de bord des agents** app.
Each person sees and edits what their own Shopify permissions allow.

---

## Change colors, title and goals — from Shopify

Shopify admin → **Content → Metaobjects** (Contenu → Métaobjets) → **Réglages du tableau de bord des agents** → **Tableau de bord des agents**
(or the **⚙ Réglages** button at the top of the app).

- Title, small heading, logo (https address of an image)
- 8 colors with a color picker: main, accent, background, cards, borders, alert, warning, neutral
- Webinar and FAM report goals per agent (gauges in the agent profile)
- Show or hide: registrations chart, packages donut, statistics

Save, then click **↻ Actualiser** in the app.

---

## Add or edit data — inside the app

- **✎ Modifier** (in an agent's profile): status, OPC, cell phone, emails, photo, package paid outside Shopify, internal notes, and every other "agence" field. If the agent has several Shopify accounts, the change is applied to all of them.
- **+ Nouvel agent**: creates the customer account with status and information.
- **Statut**: changes the Shopify tags (agent-actif, agent-formation, equipe-va, agent-inactif).
- **Forfait payé hors Shopify**: enter the end year (e.g. 2027) for a package paid by cheque or transfer; the agent then counts as paid.

---

## Add a new field (no code)

Shopify admin → **Settings → Custom data → Customers → Add definition**
(Paramètres → Données personnalisées → Clients → Ajouter une définition).
Use the namespace **`agence`** (e.g. `agence.specialite`, `agence.date_embauche`).
The field shows up automatically in the **✎ Modifier** form and in the profile ("Autres informations").

---

## Add a new feature

Charts, filters, buttons, exports… are code. Ask Claude; the changed files are replaced on GitHub (or Claude puts them there directly if the repository is connected). No Shopify reinstall needed, unless the feature needs a new permission (then run `shopify app deploy` again).

Advanced settings (tags, product types): at the top of `app.js`.

---

## Data used (customer fields)

| Field | Key | Filled by |
|---|---|---|
| OPC number | `agence.numero_opc` | imported from website / by hand |
| Cell phone | `agence.cellulaire` | imported from website / by hand |
| Work / personal email | `agence.courriel_pro`, `agence.courriel_perso` | by hand (otherwise taken from the accounts) |
| Photo | `agence.photo` | imported from website / by hand |
| Package paid outside Shopify | `agence.forfait_paye_jusqua` | by hand |
| Internal notes | `agence.notes` | by hand |
| Webinars attended | `agence.webinaires_suivis` | Shopify Flow (Tevello) |
| Training progress | `agence.progression_formation` | Shopify Flow (Tevello) |

Annual packages come from orders of the 3 "Forfait annuel" products; FAM reports come from the `rapport_fam` metaobjects.

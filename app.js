/* Tableau de bord des agents — Voyage Aquarelle
 * Application Shopify sans serveur : la page lit l'API Admin GraphQL directement
 * (« direct API access » d'App Bridge). Hors de Shopify, elle s'ouvre en mode démo.
 */
(function () {
  'use strict';

  // ---------- Réglages ----------
  const REGLAGES = {
    typeForfait: 'Forfait annuel agent',          // type de produit des forfaits annuels
    tagForfait: 'forfait-agent',                  // étiquette des produits forfaits
    tagFormation: 'agent-formation',              // étiquette du produit formation
    formationRegex: /Devenir conseiller/i,        // titre du produit formation
    objectifWebinaires: 10,                       // objectif de webinaires par agent (jauge)
    objectifRapports: 3,                          // objectif de rapports FAM par agent (jauge)
    adminStore: '',                               // rempli automatiquement en mode Shopify
  };

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const fmt = (n) => Number(n || 0).toLocaleString('fr-CA');
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  // Couleurs de Voyage Aquarelle
  // (remplacées par les Réglages enregistrés dans Shopify → Contenu → Métaobjets → « Réglages du tableau de bord des agents »)
  const VA = { vert: '#009F8B', orange: '#F48619', jaune: '#F0AF13', rouge: '#E5484D', beige: '#9DB0C2', bleu: '#296EB1', violet: '#7C6CF2', bordure: '#1D3449', bleuClair: '#296EB1' };
  const PAL = ['#296EB1', '#009F8B', '#F48619', '#7C6CF2', '#E5484D', '#1F8FBF', '#C2701A', '#5B4FD0'];
  const colorOf = (k) => { let h = 0; for (const c of String(k)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return PAL[h % PAL.length]; };
  const safeUrl = (u) => (/^https:\/\//i.test(u || '') ? u : '');

  const DEMO = !(window.shopify && window.top !== window.self) || /REMPLACER/.test(($('meta[name="shopify-api-key"]') || {}).content || '');
  const ANNEE = new Date().getFullYear();

  // ---------- Accès Shopify ----------
  async function gql(query, variables) {
    const res = await fetch('shopify:admin/api/graphql.json', { method: 'POST', body: JSON.stringify({ query, variables }) });
    const json = await res.json();
    if (json.errors && !json.data) throw new Error(json.errors.map((e) => e.message).join(' ; '));
    return json.data;
  }
  async function paginate(query, path, variables = {}) {
    let after = null, out = [];
    for (let i = 0; i < 50; i++) {
      const data = await gql(query, { ...variables, after });
      const conn = path.split('.').reduce((o, k) => o && o[k], data);
      out = out.concat(conn.nodes);
      if (!conn.pageInfo.hasNextPage) break;
      after = conn.pageInfo.endCursor;
    }
    return out;
  }

  const Q_CLIENTS = `query($after:String){ customers(first:100, after:$after, sortKey:CREATED_AT){ nodes{
    id firstName lastName createdAt tags defaultEmailAddress{emailAddress} defaultPhoneNumber{phoneNumber}
    defaultAddress{ address1 address2 city province zip }
    metafields(first:50, namespace:"agence"){ nodes{ key value type } }
  } pageInfo{hasNextPage endCursor} } }`;
  const Q_DEFINITIONS = `query{ metafieldDefinitions(first:100, ownerType:CUSTOMER, namespace:"agence"){ nodes{ key name description type{ name } } } }`;
  const Q_REGLAGES = `query{ metaobjectByHandle(handle:{type:"reglages_tableau_agents", handle:"principal"}){ id fields{ key value } } }`;
  const Q_PRODUITS = `query{ products(first:50, query:"tag:${REGLAGES.tagForfait} OR tag:${REGLAGES.tagFormation}"){ nodes{ id title productType } } }`;
  const qCommandes = (ids) => `query($after:String){ orders(first:100, after:$after, sortKey:CREATED_AT, reverse:true, query:"${ids.map((i) => 'product_id:' + i).join(' OR ')}"){ nodes{
    name createdAt displayFinancialStatus customer{ id } lineItems(first:10){ nodes{ title product{ id productType } } }
  } pageInfo{hasNextPage endCursor} } }`;
  const Q_RAPPORTS = `query($after:String){ metaobjects(type:"rapport_fam", first:100, after:$after){ nodes{
    id titre: field(key:"titre"){value} auteur: field(key:"auteur_id"){value} courriel: field(key:"auteur_courriel"){value}
    nom: field(key:"auteur_nom"){value} soumis: field(key:"soumis_le"){value} destination: field(key:"destination"){value}
  } pageInfo{hasNextPage endCursor} } }`;

  // Les champs « agence.* » de chaque client deviennent un objet { cle: valeur }
  function versChamps(c) {
    const mf = {};
    for (const m of (c.metafields && c.metafields.nodes) || []) mf[m.key] = m.value;
    return { ...c, mf };
  }

  async function chargerShopify() {
    const [clients, produits, rapports] = await Promise.all([
      paginate(Q_CLIENTS, 'customers'),
      gql(Q_PRODUITS).then((d) => d.products.nodes),
      paginate(Q_RAPPORTS, 'metaobjects').catch(() => []),
    ]);
    const ids = produits.map((p) => p.id.split('/').pop());
    const commandes = ids.length ? await paginate(qCommandes(ids), 'orders') : [];
    try { const s = await gql('query{ shop{ myshopifyDomain } }'); REGLAGES.adminStore = s.shop.myshopifyDomain.replace('.myshopify.com', ''); } catch (e) {}
    let reglages = null;
    try { reglages = (await gql(Q_REGLAGES)).metaobjectByHandle; } catch (e) {}
    let definitions = [];
    try { definitions = (await gql(Q_DEFINITIONS)).metafieldDefinitions.nodes.map((d) => ({ key: d.key, nom: d.name, description: d.description, type: d.type.name })); } catch (e) {}
    return { clients: clients.map(versChamps), commandes, rapports, reglages, definitions };
  }

  // ---------- Réglages modifiables dans Shopify ----------
  function appliquerReglages(m) {
    if (!m) return;
    const f = Object.fromEntries((m.fields || []).map((x) => [x.key, x.value]));
    const couleur = (v) => (/^#[0-9a-f]{3,8}$/i.test(v || '') ? v : null);
    const root = document.documentElement.style;
    const map = [['couleur_principale', '--va-vert', 'vert'], ['couleur_accent', '--va-orange', 'orange'], ['couleur_fond', '--bg', null],
      ['couleur_cartes', '--panel', null], ['couleur_bordures', '--line', 'bordure'], ['couleur_alerte', '--va-rouge', 'rouge'],
      ['couleur_attention', '--va-jaune', 'jaune'], ['couleur_neutre', '--va-beige', 'beige']];
    for (const [cle, varCss, js] of map) { const c = couleur(f[cle]); if (c) { root.setProperty(varCss, c); if (js) VA[js] = c; } }
    if (f.theme_par_defaut === 'clair' || f.theme_par_defaut === 'sombre') { themeDefaut = f.theme_par_defaut; if (!themeChoisi()) appliquerTheme(themeDefaut); }
    if (f.titre) { $('#titre').textContent = f.titre; document.title = f.titre; }
    if (f.sous_titre != null) $('#sous-titre').textContent = f.sous_titre;
    if (f.logo) { const u = safeUrl(f.logo); if (u) { $('#logo').src = u; $('#logo-clair').src = u; } }
    if (Number(f.objectif_webinaires) > 0) REGLAGES.objectifWebinaires = Number(f.objectif_webinaires);
    if (Number(f.objectif_rapports) > 0) REGLAGES.objectifRapports = Number(f.objectif_rapports);
    const vis = { 'carte-inscriptions': f.afficher_graphique_inscriptions, 'carte-forfaits': f.afficher_anneau_forfaits, 'carte-stats': f.afficher_statistiques };
    for (const id in vis) $('#' + id).hidden = vis[id] === 'false';
    const nb = Object.values(vis).filter((v) => v !== 'false').length;
    $('#zone-graphiques').hidden = nb === 0;
    if (nb && window.innerWidth > 1100) $('#zone-graphiques').style.gridTemplateColumns = nb === 3 ? '' : nb === 2 ? '1.4fr 1fr' : '1fr';
    if (REGLAGES.adminStore && m.id) {
      const a = $('#reglages');
      a.href = `https://admin.shopify.com/store/${REGLAGES.adminStore}/content/metaobjects/entries/reglages_tableau_agents/${m.id.split('/').pop()}`;
      a.hidden = false;
    }
  }

  // ---------- Regroupement et calculs ----------
  function construireAgents(brut) {
    const { clients, commandes, rapports } = brut;
    const v = (f) => (f && f.value) || '';
    const nomRapport = new Map(rapports.map((r) => [v(r.auteur), v(r.nom)]));
    const titre = (s) => s.split(/([ -])/).map((w) => (w.length > 1 ? w[0].toUpperCase() + w.slice(1) : w)).join('');
    const groupes = new Map();
    for (const c of clients) {
      const mail = ((c.defaultEmailAddress && c.defaultEmailAddress.emailAddress) || '').toLowerCase();
      let nom = [c.firstName, c.lastName].filter(Boolean).join(' ').trim();
      if (!nom && nomRapport.get(c.id)) nom = nomRapport.get(c.id);
      if (!nom && /@voyageaquarelle\.com$/.test(mail)) nom = titre(mail.split('@')[0].replace(/[._]+/g, ' '));
      const cle = (norm(nom).replace(/[^a-z0-9]+/g, '-') || norm(mail)).replace(/^-|-$/g, '');
      if (!groupes.has(cle)) groupes.set(cle, { cle, nom: nom || mail, comptes: [] });
      groupes.get(cle).comptes.push({ ...c, mail });
    }

    const lignes = [];
    for (const o of commandes) for (const li of o.lineItems.nodes) lignes.push({ ...o, produit: li.title, type: li.product ? li.product.productType : '' });
    const payee = (o) => o.displayFinancialStatus === 'PAID' || o.displayFinancialStatus === 'PARTIALLY_REFUNDED';

    const agents = [];
    for (const g of groupes.values()) {
      const ids = new Set(g.comptes.map((c) => c.id));
      const tags = new Set(g.comptes.flatMap((c) => c.tags || []));
      const mails = g.comptes.map((c) => c.mail).filter(Boolean);
      const pick = (k) => g.comptes.map((c) => (c.mf || {})[k]).find((x) => x != null && x !== '') || '';
      const pro = pick('courriel_pro') || mails.find((m) => /@voyageaquarelle\.com$/.test(m)) || '';
      const perso = pick('courriel_perso') || mails.find((m) => !/@voyageaquarelle\.com$/.test(m)) || '';
      const statut = tags.has('agent-inactif') ? 'Inactif' : tags.has('equipe-va') ? 'Équipe VA' : tags.has('agent-actif') ? 'Actif'
        : (tags.has('agent-formation') || tags.has('agent-formations') || [...tags].some((t) => /^Completed Devenir/i.test(t))) ? 'En formation' : 'Sans statut';
      const finie = [...tags].some((t) => /^Completed Devenir/i.test(t));
      const mes = lignes.filter((o) => o.customer && ids.has(o.customer.id) && payee(o));
      // Le cours « Devenir conseiller en voyages - Niveau 1 » inclut le forfait annuel (même règle de dates)
      const forfaits = mes.filter((o) => o.type === REGLAGES.typeForfait || REGLAGES.formationRegex.test(o.produit)).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      let valide = null;
      for (const f of forfaits) { const d = new Date(f.createdAt); const fin = d.getMonth() >= 6 ? d.getFullYear() + 1 : d.getFullYear(); if (valide == null || fin > valide) valide = fin; }
      const valideAchat = valide;
      const manuel = Number(pick('forfait_paye_jusqua')) || null;
      const payeManuel = manuel != null && (valide == null || manuel > valide);
      if (payeManuel) valide = manuel;
      const inscriptions = mes.filter((o) => REGLAGES.formationRegex.test(o.produit)).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
      let webs = [];
      let nbw = 0;
      for (const c of g.comptes) { const mf = c.mf || {}; try { if (mf.webinaires_suivis) webs = webs.concat(JSON.parse(mf.webinaires_suivis)); } catch (e) {} nbw += Number(mf.nb_webinaires) || 0; }
      webs = [...new Set(webs)];
      const progMeta = Math.max(-1, ...g.comptes.map((c) => { const x = (c.mf || {}).progression_formation; return x == null || x === '' ? -1 : Number(x); }));
      const formationPct = finie || statut === 'Actif' || statut === 'Équipe VA' ? 100 : progMeta >= 0 ? Math.min(100, Math.round(progMeta)) : statut === 'En formation' ? 0 : null;
      const sesRapports = rapports.filter((r) => ids.has(v(r.auteur)) || mails.includes(v(r.courriel).toLowerCase()));
      const parts = g.nom.split(/\s+/).filter(Boolean);
      const addr = g.comptes.map((c) => c.defaultAddress).find(Boolean);
      agents.push({
        cle: g.cle, nom: g.nom,
        initiales: ((parts[0] || '?')[0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase(),
        photo: safeUrl(pick('photo')),
        statut, formationPct, formationFinie: finie || statut === 'Actif' || statut === 'Équipe VA',
        inscription: inscriptions[0] ? inscriptions[0].createdAt.slice(0, 10) : '',
        pro, perso, cell: pick('cellulaire') || g.comptes.map((c) => c.defaultPhoneNumber && c.defaultPhoneNumber.phoneNumber).find(Boolean) || '',
        adresse: addr ? [addr.address1, addr.address2, addr.city, addr.province, addr.zip].filter(Boolean).join(', ') : '',
        opc: pick('numero_opc'),
        champs: Object.assign({}, ...g.comptes.slice().reverse().map((c) => c.mf || {})),
        payeManuel, notes: pick('notes'),
        forfait: payeManuel ? 'Payé (indiqué à la main)' : forfaits[0] ? (REGLAGES.formationRegex.test(forfaits[0].produit) ? 'Inclus avec la formation' : forfaits[0].produit.replace(/^Forfait annuel\s*/i, '')) : '',
        forfaitAchat: forfaits[0] ? forfaits[0].createdAt.slice(0, 10) : '',
        valide, valideAchat, forfaitEnLigne: forfaits[0] ? (REGLAGES.formationRegex.test(forfaits[0].produit) ? 'inclus avec la formation' : forfaits[0].produit.replace(/^Forfait annuel\s*/i, '')) : '', paye: valide != null && valide >= ANNEE, payeSuivante: valide != null && valide >= ANNEE + 1,
        webinaires: webs.length || nbw, webinairesListe: webs,
        rapports: sesRapports.length, rapportsListe: sesRapports.map((r) => v(r.titre) + (v(r.destination) ? ' — ' + v(r.destination) : '')),
        comptes: g.comptes.map((c) => ({ id: c.id.split('/').pop(), mail: c.mail })),
        tags: [...tags],
      });
    }
    agents.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
    const inscriptionsParClient = new Map();
    for (const o of lignes) if (o.customer && payee(o) && REGLAGES.formationRegex.test(o.produit)) {
      const prev = inscriptionsParClient.get(o.customer.id); if (!prev || o.createdAt < prev) inscriptionsParClient.set(o.customer.id, o.createdAt);
    }
    return { agents, inscriptions: [...inscriptionsParClient.values()], nbComptes: clients.length, nbRapports: rapports.length, definitions: brut.definitions || [] };
  }

  // ---------- Dessins ----------
  const SVGNS = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs) => { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) { const v = String(attrs[k]); if (v.startsWith('var(')) e.style.setProperty(k, v); else e.setAttribute(k, v); } return e; };
  function arc(cx, cy, r, a0, a1) {
    const p = (a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
    const [x0, y0] = p(a0), [x1, y1] = p(a1);
    return `M ${x0} ${y0} A ${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1} ${y1}`;
  }
  function jauge(pct, valeur, sous, couleur, taille = 200) {
    const s = svg('svg', { viewBox: '0 0 200 160', role: 'img', 'aria-label': valeur + ' ' + sous });
    const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25, r = 78, cx = 100, cy = 95;
    s.append(svg('path', { d: arc(cx, cy, r, a0, a1), stroke: 'var(--line)', 'stroke-width': 12, fill: 'none', 'stroke-linecap': 'round' }));
    const p = Math.max(0, Math.min(1, pct || 0));
    if (p > 0) {
      const id = 'g' + Math.random().toString(36).slice(2);
      const defs = svg('defs', {}); const lg = svg('linearGradient', { id, x1: '0', y1: '0', x2: '1', y2: '0' });
      lg.append(svg('stop', { offset: '0%', 'stop-color': couleur, 'stop-opacity': '.8' }), svg('stop', { offset: '100%', 'stop-color': couleur }));
      defs.append(lg); s.append(defs);
      const path = svg('path', { d: arc(cx, cy, r, a0, a0 + (a1 - a0) * Math.min(p, 0.9999)), stroke: `url(#${id})`, 'stroke-width': 12, fill: 'none', 'stroke-linecap': 'round' });
            s.append(path);
    }
    const t = svg('text', { x: cx, y: cy + 6, 'text-anchor': 'middle', class: 'g-val' }); t.textContent = valeur;
    const t2 = svg('text', { x: cx, y: cy + 28, 'text-anchor': 'middle', class: 'g-sub' }); t2.textContent = sous;
    s.append(t, t2);
    return s;
  }
  const couleurPct = (p) => (p >= 0.75 ? VA.vert : p >= 0.4 ? VA.jaune : VA.rouge);

  function barres(conteneur, donnees) {
    conteneur.replaceChildren();
    const W = conteneur.clientWidth || 600, H = conteneur.clientHeight || 220, m = { t: 16, r: 8, b: 26, l: 28 };
    const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Inscriptions à la formation par mois' });
    const max = Math.max(1, ...donnees.map((d) => d.n));
    const pas = Math.ceil(max / 4) || 1;
    const bw = (W - m.l - m.r) / donnees.length;
    for (let y = 0; y <= max; y += pas) {
      const yy = H - m.b - (y / max) * (H - m.t - m.b);
      s.append(svg('line', { x1: m.l, x2: W - m.r, y1: yy, y2: yy, stroke: 'var(--line)', 'stroke-dasharray': '3 4' }));
      const t = svg('text', { x: m.l - 6, y: yy + 4, 'text-anchor': 'end', class: 'axis' }); t.textContent = y; t.setAttribute('class', 'svg-muted'); t.setAttribute('font-size', '11'); s.append(t);
    }
    const tip = el('div', 'tip');
    donnees.forEach((d, i) => {
      const h = (d.n / max) * (H - m.t - m.b);
      const x = m.l + i * bw + bw * 0.18, w = bw * 0.64, y = H - m.b - h;
      const r = svg('rect', { x, y, width: w, height: Math.max(h, d.n ? 2 : 0), rx: Math.min(8, w / 2), fill: i === donnees.length - 1 ? VA.orange : VA.bleu });
      r.addEventListener('mouseenter', () => { tip.textContent = `${d.label} : ${d.n} inscription${d.n > 1 ? 's' : ''}`; tip.style.left = x + w / 2 + 'px'; tip.style.top = y + 'px'; tip.style.opacity = 1; });
      r.addEventListener('mouseleave', () => { tip.style.opacity = 0; });
      s.append(r);
      if (d.n) { const v = svg('text', { x: x + w / 2, y: y - 5, 'text-anchor': 'middle', class: 'svg-fg2', 'font-size': '11' }); v.textContent = d.n; s.append(v); }
      if (donnees.length <= 12 && (W > 480 || i % 2 === 0)) { const t = svg('text', { x: x + w / 2, y: H - 8, 'text-anchor': 'middle', class: 'svg-muted', 'font-size': '11' }); t.textContent = d.court; s.append(t); }
    });
    conteneur.append(s, tip);
  }

  function anneau(conteneur, legende, parts, total) {
    conteneur.replaceChildren(); legende.replaceChildren();
    const s = svg('svg', { viewBox: '0 0 200 200', role: 'img', 'aria-label': 'Répartition des forfaits' });
    const r = 78, c = 2 * Math.PI * r; let off = 0;
    s.append(svg('circle', { cx: 100, cy: 100, r, fill: 'none', stroke: 'var(--line)', 'stroke-width': 18 }));
    for (const p of parts) {
      if (!p.n) continue;
      const len = (p.n / Math.max(total, 1)) * c;
      s.append(svg('circle', { cx: 100, cy: 100, r, fill: 'none', stroke: p.couleur, 'stroke-width': 18, 'stroke-linecap': 'butt', 'stroke-dasharray': `${Math.max(len - 2, 0)} ${c}`, 'stroke-dashoffset': -off, transform: 'rotate(-90 100 100)' }));
      off += len;
    }
    const t1 = svg('text', { x: 100, y: 96, 'text-anchor': 'middle', class: 'svg-muted', 'font-size': '13' }); t1.textContent = 'Total';
    const t2 = svg('text', { x: 100, y: 126, 'text-anchor': 'middle', class: 'svg-fg', 'font-size': '34', 'font-weight': '600' }); t2.textContent = fmt(total);
    s.append(t1, t2); conteneur.append(s);
    for (const p of parts) {
      const li = el('li'); const i = el('i'); i.style.background = p.couleur;
      li.append(i, el('span', null, p.label), el('b', null, `${fmt(p.n)} (${total ? Math.round((100 * p.n) / total) : 0} %)`));
      legende.append(li);
    }
  }

  // ---------- Rendu ----------
  const etat = { q: '', statut: '', forfait: '', tri: 'nom', data: null };
  const actif = (a) => a.statut === 'Actif' || a.statut === 'Équipe VA';

  function avatar(a, cls = 'avatar') {
    const d = el('div', cls); d.style.background = colorOf(a.cle);
    if (a.photo) { const img = el('img'); img.alt = ''; img.loading = 'lazy'; img.src = a.photo; img.onerror = () => { img.remove(); d.textContent = a.initiales; }; d.append(img); } else d.textContent = a.initiales;
    return d;
  }
  const pillStatut = (s) => el('span', 'pill ' + (s === 'Actif' ? 'ok' : s === 'Équipe VA' ? 'team' : s === 'En formation' ? 'warn' : s === 'Inactif' ? 'bad' : ''), s);

  function rendreKpi() {
    const { agents, inscriptions, nbComptes, nbRapports } = etat.data;
    $$('.annee').forEach((e) => (e.textContent = ANNEE));
    $$('.annee-suiv').forEach((e) => (e.textContent = ANNEE + 1));
    const actifs = agents.filter(actif);
    const payes = actifs.filter((a) => a.paye).length;
    $('#k-actifs').textContent = fmt(actifs.length);
    $('#k-equipe').textContent = fmt(agents.filter((a) => a.statut === 'Équipe VA').length);
    $('#k-total').textContent = fmt(nbComptes);
    $('#k-nonpayes').textContent = fmt(actifs.length - payes);
    $('#k-suivante').textContent = fmt(agents.filter((a) => a.payeSuivante).length);
    const enForm = agents.filter((a) => a.statut === 'En formation');
    $('#k-formation').textContent = fmt(enForm.length);
    $('#k-webinaires').textContent = fmt(agents.reduce((s, a) => s + a.webinaires, 0));
    $('#k-rapports').textContent = fmt(nbRapports);
    $('#k-incompletes').textContent = fmt(actifs.filter((a) => !a.opc || !a.cell).length);

    const pP = actifs.length ? payes / actifs.length : 0;
    $('#g-payes').replaceChildren(jauge(pP, Math.round(pP * 100) + ' %', `${payes} sur ${actifs.length}`, couleurPct(pP)));
    const suivis = agents.filter((a) => a.formationPct != null && a.statut !== 'Sans statut');
    const finis = suivis.filter((a) => a.formationFinie).length;
    const pF = suivis.length ? finis / suivis.length : 0;
    $('#g-formation').replaceChildren(jauge(pF, Math.round(pF * 100) + ' %', `${finis} sur ${suivis.length} inscrits`, VA.vert));

    const mois = [];
    const now = new Date();
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const cle = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      mois.push({ cle, n: 0, label: d.toLocaleDateString('fr-CA', { month: 'long', year: 'numeric' }), court: d.toLocaleDateString('fr-CA', { month: 'short' }).replace('.', '') });
    }
    for (const iso of inscriptions) { const m = mois.find((x) => x.cle === iso.slice(0, 7)); if (m) m.n++; }
    etat.mois = mois;
    barres($('#c-inscriptions'), mois);

    const parPlan = (p) => actifs.filter((a) => a.paye && norm(a.forfait).includes(p)).length;
    const parts = [
      { label: 'Essentiel', n: parPlan('essentiel'), couleur: VA.vert },
      { label: 'Évolution', n: parPlan('evolution'), couleur: VA.orange },
      { label: 'Performance', n: parPlan('performance'), couleur: VA.violet },
      { label: 'Avec la formation', n: parPlan('inclus avec la formation'), couleur: VA.bleu },
      { label: 'Non payé', n: actifs.length - payes, couleur: VA.rouge },
    ];
    anneau($('#c-forfaits'), $('#l-forfaits'), parts, actifs.length);
  }

  function filtrer() {
    const q = norm(etat.q).trim();
    let rows = etat.data.agents.filter((a) => {
      if (etat.statut && a.statut !== etat.statut) return false;
      if (etat.forfait === 'paye' && !a.paye) return false;
      if (etat.forfait === 'nonpaye' && (a.paye || !actif(a))) return false;
      if (etat.forfait === 'suivante' && !a.payeSuivante) return false;
      if (q) { const hay = norm([a.nom, a.pro, a.perso, a.opc, a.cell, a.adresse, a.statut].join(' ')); if (!q.split(/\s+/).every((t) => hay.includes(t))) return false; }
      return true;
    });
    const t = etat.tri;
    if (t !== 'nom') rows = rows.slice().sort((a, b) => (t === 'formation' ? (b.formationPct ?? -1) - (a.formationPct ?? -1) : b[t] - a[t]) || a.nom.localeCompare(b.nom, 'fr'));
    return rows;
  }

  function rendreListe() {
    const rows = filtrer();
    const total = etat.data.agents.length;
    $('#count').textContent = `${rows.length} agent${rows.length > 1 ? 's' : ''} affiché${rows.length > 1 ? 's' : ''}${rows.length !== total ? ' sur ' + total : ''}`;
    const tb = $('#rows');
    if (!rows.length) { const tr = el('tr'); const td = el('td', 'empty', 'Aucun agent ne correspond à ces filtres.'); td.colSpan = 7; tr.append(td); tb.replaceChildren(tr); return; }
    const frag = document.createDocumentFragment();
    for (const a of rows) {
      const tr = el('tr');
      const who = el('div', 'who'); const txt = el('div');
      txt.append(el('div', 'who-name', a.nom), el('div', 'who-mail', a.pro || a.perso || ''));
      who.append(avatar(a), txt);
      const td1 = el('td'); td1.append(who);
      const td2 = el('td'); td2.append(pillStatut(a.statut));
      const td3 = el('td');
      if (a.paye) td3.append(el('span', 'pill ok', 'Payé' + (a.forfait ? ' · ' + a.forfait : '')));
      else td3.append(el('span', 'pill ' + (actif(a) ? 'bad' : ''), 'Non payé'));
      const td4 = el('td');
      if (a.formationPct == null) td4.append(el('span', 'dim', '—'));
      else { const b = el('span', 'bar'); const i = el('i'); i.style.width = a.formationPct + '%'; b.append(i); td4.append(b, el('span', 'bar-txt', a.formationPct + ' %')); }
      const td5 = el('td', 'num', fmt(a.webinaires));
      const td6 = el('td', 'num', fmt(a.rapports));
      const td7 = el('td', a.opc ? '' : 'dim', a.opc || '—');
      tr.append(td1, td2, td3, td4, td5, td6, td7);
      tr.addEventListener('click', () => ouvrirFiche(a));
      frag.append(tr);
    }
    tb.replaceChildren(frag);
  }

  function ouvrirFiche(a, garderDefilement) {
    const d = $('#drawer'); const haut = garderDefilement ? d.scrollTop : 0;
    const hero = el('div', 'd-hero');
    const close = el('button', 'd-close', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Fermer'); close.onclick = fermerFiche;
    const id = el('div', 'd-id'); const info = el('div');
    const pills = el('div', 'd-pills'); pills.append(pillStatut(a.statut));
    pills.append(el('span', 'pill ' + (a.paye ? 'ok' : actif(a) ? 'bad' : ''), a.paye ? `Forfait ${ANNEE} payé` : `Forfait ${ANNEE} non payé`));
    info.append(el('h2', 'd-name', a.nom), pills);
    id.append(avatar(a, 'd-photo'), info);
    const edit = el('button', 'btn d-edit', '✎ Modifier'); edit.type = 'button'; edit.onclick = () => ouvrirEdition(a);
    hero.append(close, id, edit);

    const body = el('div', 'd-body');
    const gg = el('div', 'd-gauges');
    const mk = (svgEl, lbl) => { const c = el('div', 'd-gauge'); c.append(svgEl, el('div', 'lbl', lbl)); return c; };
    const pf = a.formationPct == null ? 0 : a.formationPct / 100;
    gg.append(
      mk(jauge(pf, a.formationPct == null ? '—' : a.formationPct + ' %', a.formationFinie ? 'complétée' : 'en cours', VA.vert), 'Formation'),
      mk(jauge(a.webinaires / REGLAGES.objectifWebinaires, String(a.webinaires), `objectif ${REGLAGES.objectifWebinaires}`, VA.orange), 'Webinaires'),
      mk(jauge(a.rapports / REGLAGES.objectifRapports, String(a.rapports), `objectif ${REGLAGES.objectifRapports}`, VA.violet), 'Rapports FAM'),
    );
    body.append(actionsRapides(a), gg);

    const sec = (t) => { const s = el('section', 'd-sec'); s.append(el('h4', null, t)); return s; };
    const dl = (pairs) => {
      const x = el('dl', 'd-dl');
      for (const [k, v, type] of pairs) {
        const dd = el('dd');
        if (!v) { dd.className = 'tbd'; dd.textContent = 'À compléter'; }
        else if (type === 'mail') { const l = el('a', null, v); l.href = 'mailto:' + v; dd.append(l); }
        else if (type === 'tel') { const l = el('a', null, v.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3')); l.href = 'tel:' + v.replace(/[^\d+]/g, ''); dd.append(l); }
        else dd.textContent = v;
        x.append(el('dt', null, k), dd);
      }
      return x;
    };
    const s1 = sec('Coordonnées'); s1.append(dl([['Courriel pro', a.pro, 'mail'], ['Courriel perso', a.perso, 'mail'], ['Cellulaire', a.cell, 'tel'], ['Adresse', a.adresse], ['Numéro OPC', a.opc]]));
    const s2 = sec('Forfait et formation');
    const pas = (v, t) => v || t;
    const s2dl = dl([['Forfait', pas(a.forfait, 'Aucun achat')], ['Acheté le', pas(a.forfaitAchat, '—')], ['Valide jusqu’au', a.valide ? '31 décembre ' + a.valide : '—'], ['Formation', a.formationFinie ? 'Complétée' : a.formationPct != null ? 'En cours' : '—'], ['Inscription', pas(a.inscription, '—')]]);
    s2.append(s2dl);
    const liste = (t, items, vide) => { const s = sec(t); if (items.length) { const ul = el('ul', 'd-list'); items.forEach((i) => ul.append(el('li', null, i))); s.append(ul); } else s.append(el('p', 'dim', vide)); return s; };
    const s5 = sec('Comptes Shopify'); const links = el('div', 'd-links');
    for (const c of a.comptes) {
      const l = el('a', null, c.mail || c.id);
      l.href = REGLAGES.adminStore ? `https://admin.shopify.com/store/${REGLAGES.adminStore}/customers/${c.id}` : '#';
      l.target = '_top'; l.rel = 'noopener';
      links.append(l);
    }
    s5.append(links);
    const extra = [];
    if (a.notes) { const sn = sec('Notes internes'); sn.append(el('p', 'd-notes', a.notes)); extra.push(sn); }
    const ai = autresInfos(a); if (ai) extra.push(ai);
    body.append(s1, s2, ...extra, liste('Webinaires suivis', a.webinairesListe, 'Aucun webinaire enregistré pour l’instant.'), liste('Rapports FAM', a.rapportsListe, 'Aucun rapport soumis.'), s5);

    d.replaceChildren(hero, body);
    d.hidden = false; d.setAttribute('aria-hidden', 'false'); $('#overlay').hidden = false;
    if (garderDefilement) d.scrollTop = haut; else close.focus();
  }
  function fermerFiche() { const d = $('#drawer'); d.hidden = true; d.setAttribute('aria-hidden', 'true'); $('#overlay').hidden = true; }

  function rendreFiltres() {
    const sel = $('#f-forfait');
    sel.replaceChildren(new Option('Forfait : tous', ''), new Option(`Forfait ${ANNEE} payé`, 'paye'), new Option(`Forfait ${ANNEE} non payé (actifs)`, 'nonpaye'), new Option(`Déjà payé pour ${ANNEE + 1}`, 'suivante'));
    sel.value = etat.forfait;
  }

  async function charger() {
    $('#loading').hidden = false; $('#error').hidden = true;
    try {
      const brut = DEMO ? { ...window.VA_DEMO, clients: window.VA_DEMO.clients.map(versChamps) } : await chargerShopify();
      appliquerReglages(brut.reglages);
      etat.data = construireAgents(brut);
      $('#main').hidden = false;
      rendreFiltres(); rendreKpi(); rendreListe();
      $('#updated').textContent = 'Mis à jour à ' + new Date().toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      $('#error').hidden = false;
      $('#error').textContent = 'Impossible de charger les données Shopify : ' + (e && e.message ? e.message : e);
    } finally { $('#loading').hidden = true; }
  }


  // ---------- Ajout et modification ----------
  const NON_MODIFIABLES = new Set(['webinaires_suivis', 'nb_webinaires', 'rappel_envoye']);
  const ORDRE = ['numero_opc', 'cellulaire', 'courriel_pro', 'courriel_perso', 'photo', 'forfait_paye_jusqua', 'progression_formation', 'notes'];
  const DEJA_AFFICHES = new Set([...ORDRE, ...NON_MODIFIABLES]);
  const STATUTS = ['Actif', 'En formation', 'Équipe VA', 'Inactif'];
  const ETIQUETTES = {
    'Actif': { ajout: ['agent-actif'], retrait: ['agent-inactif'] },
    'En formation': { ajout: ['agent-formation'], retrait: ['agent-actif', 'equipe-va', 'agent-inactif'] },
    'Équipe VA': { ajout: ['equipe-va', 'agent-actif'], retrait: ['agent-inactif'] },
    'Inactif': { ajout: ['agent-inactif'], retrait: ['agent-actif', 'equipe-va'] },
  };

  function champsEditables() {
    const defs = (etat.data.definitions || []).filter((d) => !NON_MODIFIABLES.has(d.key) && d.key !== 'forfait_paye_jusqua' && !/^list\./.test(d.type));
    return defs.sort((x, y) => {
      const ix = ORDRE.indexOf(x.key), iy = ORDRE.indexOf(y.key);
      return (ix < 0 ? 99 : ix) - (iy < 0 ? 99 : iy) || x.nom.localeCompare(y.nom, 'fr');
    });
  }

  function controle(def, valeur) {
    let input;
    if (def.type === 'multi_line_text_field') { input = el('textarea', 'inp'); input.rows = 3; }
    else if (def.type === 'boolean') { input = el('select', 'inp'); input.append(new Option('—', ''), new Option('Oui', 'true'), new Option('Non', 'false')); }
    else {
      input = el('input', 'inp');
      input.type = def.type === 'number_integer' || def.type === 'number_decimal' ? 'number' : def.type === 'date' ? 'date' : def.type === 'color' ? 'color' : def.type === 'url' ? 'url' : 'text';
      if (def.type === 'number_decimal') input.step = 'any';
    }
    input.value = valeur || '';
    input.dataset.key = def.key; input.dataset.type = def.type;
    return input;
  }

  function ouvrirEdition(a) {
    const nouveau = !a;
    const d = $('#drawer');
    const hero = el('div', 'd-hero');
    const close = el('button', 'd-close', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Fermer'); close.onclick = fermerFiche;
    hero.append(close, el('h2', 'd-name', nouveau ? 'Nouvel agent' : 'Modifier · ' + a.nom));
    if (!nouveau && a.comptes.length > 1) hero.append(el('p', 'dim', `Les changements seront appliqués à ses ${a.comptes.length} comptes Shopify.`));

    const form = el('form', 'd-body form');
    const ligne = (label, ctrl, aide) => { const l = el('label', 'f-row'); l.append(el('span', 'f-lbl', label), ctrl); if (aide) l.append(el('span', 'f-aide', aide)); return l; };

    if (nouveau) {
      const sec = el('section', 'd-sec'); sec.append(el('h4', null, 'Identité'));
      const p = el('input', 'inp'); p.required = true; p.name = 'prenom';
      const n = el('input', 'inp'); n.required = true; n.name = 'nom';
      const m = el('input', 'inp'); m.type = 'email'; m.required = true; m.name = 'courriel';
      sec.append(ligne('Prénom', p), ligne('Nom', n), ligne('Courriel de connexion', m, 'Sert à se connecter au portail. Doit être unique.'));
      form.append(sec);
    }
    const s0 = el('section', 'd-sec'); s0.append(el('h4', null, 'Statut'));
    const st = el('select', 'inp'); st.name = 'statut';
    STATUTS.forEach((x) => st.append(new Option(x, x)));
    st.value = nouveau ? 'En formation' : (STATUTS.includes(a.statut) ? a.statut : 'Actif');
    s0.append(ligne('Statut', st, 'Change les étiquettes du client dans Shopify.'));
    form.append(s0);

    const s1 = el('section', 'd-sec'); s1.append(el('h4', null, 'Informations'));
    for (const def of champsEditables()) {
      const aide = def.key === 'forfait_paye_jusqua' ? 'Seulement si le forfait a été payé hors du portail (chèque, virement…).' : def.key === 'photo' ? 'Adresse https d’une image.' : def.description || '';
      s1.append(ligne(def.nom, controle(def, nouveau ? '' : a.champs[def.key]), aide));
    }
    form.append(s1);

    const msg = el('p', 'f-msg');
    const actions = el('div', 'f-actions');
    const annuler = el('button', 'btn', 'Annuler'); annuler.type = 'button'; annuler.onclick = () => (nouveau ? fermerFiche() : ouvrirFiche(a));
    const ok = el('button', 'btn btn-primary', nouveau ? 'Créer l’agent' : 'Enregistrer'); ok.type = 'submit';
    actions.append(annuler, ok);
    form.append(msg, actions);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      msg.className = 'f-msg'; msg.textContent = '';
      if (DEMO) { msg.className = 'f-msg warn'; msg.textContent = 'Mode démo : rien n’est enregistré. Dans Shopify, ce bouton enregistre les changements.'; return; }
      ok.disabled = true; ok.textContent = 'Enregistrement…';
      try {
        const cle = nouveau ? await creerAgent(form) : await enregistrerAgent(a, form);
        await charger();
        const b = etat.data.agents.find((x) => x.cle === cle || (nouveau && x.comptes.some((c) => c.mail === cle)));
        if (b) ouvrirFiche(b); else fermerFiche();
      } catch (err) {
        msg.className = 'f-msg bad'; msg.textContent = 'Non enregistré : ' + (err && err.message ? err.message : err);
        ok.disabled = false; ok.textContent = nouveau ? 'Créer l’agent' : 'Enregistrer';
      }
    });

    d.replaceChildren(hero, form);
    d.hidden = false; d.setAttribute('aria-hidden', 'false'); $('#overlay').hidden = false;
    d.scrollTop = 0;
  }

  function lireChamps(form) {
    const out = {};
    for (const i of $$('[data-key]', form)) {
      const v = i.value.trim();
      if (v && i.dataset.type === 'url' && !/^https:\/\//i.test(v)) throw new Error('L’adresse de « ' + i.closest('label').querySelector('.f-lbl').textContent + ' » doit commencer par https://');
      if (v && i.dataset.type === 'number_integer' && !/^-?\d+$/.test(v)) throw new Error('« ' + i.closest('label').querySelector('.f-lbl').textContent + ' » doit être un nombre entier.');
      out[i.dataset.key] = { value: v, type: i.dataset.type };
    }
    return out;
  }
  const erreurs = (res) => { const ue = res && res.userErrors; if (ue && ue.length) throw new Error(ue.map((x) => x.message).join(' ; ')); };

  async function enregistrerAgent(a, form) {
    const valeurs = lireChamps(form);
    const owners = a.comptes.map((c) => 'gid://shopify/Customer/' + c.id);
    const aEcrire = [], aEffacer = [];
    for (const [key, { value, type }] of Object.entries(valeurs)) {
      if (value === (a.champs[key] || '')) continue;
      for (const ownerId of owners) {
        if (value === '') aEffacer.push({ ownerId, namespace: 'agence', key });
        else aEcrire.push({ ownerId, namespace: 'agence', key, type, value });
      }
    }
    for (let i = 0; i < aEcrire.length; i += 25) {
      const r = await gql('mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ userErrors{ field message } } }', { m: aEcrire.slice(i, i + 25) });
      erreurs(r.metafieldsSet);
    }
    if (aEffacer.length) {
      const r = await gql('mutation($m:[MetafieldIdentifierInput!]!){ metafieldsDelete(metafields:$m){ userErrors{ field message } } }', { m: aEffacer });
      erreurs(r.metafieldsDelete);
    }
    const statut = form.elements.statut.value;
    if (statut !== a.statut) await changerStatut(a, statut);
    return a.cle;
  }

  async function changerStatut(a, statut) {
    const { ajout, retrait } = ETIQUETTES[statut];
    for (const c of a.comptes) {
      const id = 'gid://shopify/Customer/' + c.id;
      const r1 = await gql('mutation($id:ID!,$t:[String!]!){ tagsAdd(id:$id, tags:$t){ userErrors{ field message } } }', { id, t: ajout });
      erreurs(r1.tagsAdd);
      const r2 = await gql('mutation($id:ID!,$t:[String!]!){ tagsRemove(id:$id, tags:$t){ userErrors{ field message } } }', { id, t: retrait });
      erreurs(r2.tagsRemove);
    }
  }

  // ---------- Actions rapides (un clic) ----------
  // Même règle que le forfait : janvier à juin → 31 déc. de l'année; à partir de juillet → 31 déc. de l'année suivante
  const anneeCouverte = (d = new Date()) => (d.getMonth() >= 6 ? d.getFullYear() + 1 : d.getFullYear());

  function avis(texte, mauvais) {
    let t = $('#avis');
    if (!t) { t = el('div', 'avis'); t.id = 'avis'; t.setAttribute('role', 'status'); document.body.append(t); }
    t.textContent = texte; t.classList.toggle('bad', !!mauvais); t.classList.add('on');
    clearTimeout(avis.minuterie); avis.minuterie = setTimeout(() => t.classList.remove('on'), 2600);
  }

  function interrupteur(on, verrouille, quandChange) {
    const b = el('button', 'switch' + (on ? ' on' : '')); b.type = 'button';
    b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(on)); b.append(el('i'));
    b.disabled = !!verrouille;
    b.onclick = async () => {
      const nv = !b.classList.contains('on');
      b.classList.toggle('on', nv); b.setAttribute('aria-checked', String(nv)); b.disabled = true;
      try { await quandChange(nv); }
      catch (e) { b.classList.toggle('on', !nv); b.setAttribute('aria-checked', String(!nv)); b.disabled = false; avis('Non enregistré : ' + (e && e.message ? e.message : e), true); }
    };
    return b;
  }

  function apresChangement(a, message) {
    rendreKpi(); rendreListe(); ouvrirFiche(a, true);
    avis(DEMO ? message + ' (mode démo : rien n’est enregistré)' : message);
  }

  async function changerForfait(a, paye) {
    const annee = Math.max(anneeCouverte(), ANNEE);
    if (!DEMO) {
      const owners = a.comptes.map((c) => 'gid://shopify/Customer/' + c.id);
      if (paye) {
        const r = await gql('mutation($m:[MetafieldsSetInput!]!){ metafieldsSet(metafields:$m){ userErrors{ field message } } }',
          { m: owners.map((ownerId) => ({ ownerId, namespace: 'agence', key: 'forfait_paye_jusqua', type: 'number_integer', value: String(annee) })) });
        erreurs(r.metafieldsSet);
      } else {
        const r = await gql('mutation($m:[MetafieldIdentifierInput!]!){ metafieldsDelete(metafields:$m){ userErrors{ field message } } }',
          { m: owners.map((ownerId) => ({ ownerId, namespace: 'agence', key: 'forfait_paye_jusqua' })) });
        erreurs(r.metafieldsDelete);
      }
    }
    a.champs.forfait_paye_jusqua = paye ? String(annee) : '';
    a.payeManuel = paye && (a.valideAchat == null || annee > a.valideAchat);
    a.valide = a.payeManuel ? annee : a.valideAchat;
    a.paye = a.valide != null && a.valide >= ANNEE; a.payeSuivante = a.valide != null && a.valide >= ANNEE + 1;
    a.forfait = a.payeManuel ? 'Payé (indiqué à la main)' : a.forfaitEnLigne ? (a.forfaitEnLigne === 'inclus avec la formation' ? 'Inclus avec la formation' : a.forfaitEnLigne) : '';
    apresChangement(a, paye ? `${a.nom} : forfait payé jusqu’au 31 déc. ${a.valide}` : `${a.nom} : forfait marqué non payé`);
  }

  function actionsRapides(a) {
    const s = el('section', 'd-quick');
    // Forfait payé : oui / non
    const enLigne = a.valideAchat != null && a.valideAchat >= ANNEE;
    const row = el('div', 'q-row'); const txt = el('div', 'q-txt');
    txt.append(el('div', 'q-titre', 'Forfait payé'));
    txt.append(el('div', 'q-sous', enLigne
      ? `Payé en ligne (${a.forfaitEnLigne}) · valide jusqu’au 31 déc. ${a.valideAchat}`
      : a.paye ? `Oui · valide jusqu’au 31 déc. ${a.valide}`
      : `Non · active si l’agent a payé autrement (chèque, virement…)`));
    row.append(txt, interrupteur(a.paye, enLigne, (v) => changerForfait(a, v)));
    // Statut en un clic
    const row2 = el('div', 'q-row q-col');
    row2.append(el('div', 'q-titre', 'Statut'));
    const seg = el('div', 'seg');
    for (const sx of STATUTS) {
      const b = el('button', 'seg-b' + (a.statut === sx ? ' on' : ''), sx === 'Équipe VA' ? 'Équipe' : sx); b.type = 'button';
      b.onclick = async () => {
        if (a.statut === sx) return;
        $$('.seg-b', seg).forEach((x) => { x.disabled = true; x.classList.toggle('on', x === b); });
        try { if (!DEMO) await changerStatut(a, sx); a.statut = sx; apresChangement(a, `${a.nom} : statut « ${sx} »`); }
        catch (e) { avis('Non enregistré : ' + (e && e.message ? e.message : e), true); ouvrirFiche(a, true); }
      };
      seg.append(b);
    }
    row2.append(seg);
    s.append(row, row2);
    return s;
  }

  async function creerAgent(form) {
    const valeurs = lireChamps(form);
    const courriel = form.elements.courriel.value.trim().toLowerCase();
    const metafields = Object.entries(valeurs).filter(([, x]) => x.value !== '').map(([key, x]) => ({ namespace: 'agence', key, type: x.type, value: x.value }));
    const input = { firstName: form.elements.prenom.value.trim(), lastName: form.elements.nom.value.trim(), email: courriel, tags: ETIQUETTES[form.elements.statut.value].ajout, metafields };
    const r = await gql('mutation($i:CustomerInput!){ customerCreate(input:$i){ customer{ id } userErrors{ field message } } }', { i: input });
    erreurs(r.customerCreate);
    return courriel;
  }

  function autresInfos(a) {
    const defs = (etat.data.definitions || []).filter((d) => !DEJA_AFFICHES.has(d.key) && a.champs[d.key]);
    if (!defs.length) return null;
    const s = el('section', 'd-sec'); s.append(el('h4', null, 'Autres informations'));
    const x = el('dl', 'd-dl');
    for (const d of defs) {
      let v = a.champs[d.key];
      if (d.type === 'boolean') v = v === 'true' ? 'Oui' : 'Non';
      if (/^list\./.test(d.type)) { try { v = JSON.parse(v).join(', '); } catch (e) {} }
      x.append(el('dt', null, d.nom), el('dd', null, v));
    }
    s.append(x);
    return s;
  }

  // ---------- Thème sombre / clair ----------
  const THEME_CLE = 'va-theme';
  let themeDefaut = 'sombre';
  function themeChoisi() { try { return localStorage.getItem(THEME_CLE); } catch (e) { return null; } }
  function appliquerTheme(t) {
    document.documentElement.dataset.theme = t;
    const b = $('#theme'); if (b) { b.textContent = t === 'clair' ? '☾' : '☀'; b.title = t === 'clair' ? 'Passer au thème sombre' : 'Passer au thème clair'; b.setAttribute('aria-label', b.title); }
  }
  appliquerTheme(themeChoisi() || themeDefaut);
  // ---------- Événements ----------
  $('#demo-badge').hidden = !DEMO;
  $('#q').addEventListener('input', (e) => { etat.q = e.target.value; rendreListe(); });
  $('#chips').addEventListener('click', (e) => { const b = e.target.closest('.chip'); if (!b) return; etat.statut = b.dataset.statut; $$('.chip').forEach((x) => x.classList.toggle('on', x === b)); rendreListe(); });
  $('#f-forfait').addEventListener('change', (e) => { etat.forfait = e.target.value; rendreListe(); });
  $('#tri').addEventListener('change', (e) => { etat.tri = e.target.value; rendreListe(); });
  $('#refresh').addEventListener('click', charger);
  $('#theme').addEventListener('click', () => {
    const t = document.documentElement.dataset.theme === 'clair' ? 'sombre' : 'clair';
    try { localStorage.setItem(THEME_CLE, t); } catch (e) {}
    appliquerTheme(t);
  });
  $('#nouvel-agent').addEventListener('click', () => { if (etat.data) ouvrirEdition(null); });
  $('#overlay').addEventListener('click', fermerFiche);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fermerFiche(); });
  let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (etat.mois) barres($('#c-inscriptions'), etat.mois); }, 150); });
  charger();
})();

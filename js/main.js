/* =========================================================
   Portfolio — Yoann Montesinos
   Lit content/profile.json et content/projects.json,
   puis construit la page. Aucun texte du site n'est écrit ici :
   tout se modifie dans les fichiers JSON (ou via Pages CMS).
   ========================================================= */

"use strict";

const CONTENT = {
  profile: "content/profile.json",
  projects: "content/projects.json",
};
const PROJECT_HASH_PREFIX = "#projet-";
const DOWNLOAD_EXTENSIONS = /\.(zip|rar|7z|exe|msi|apk|pdf|unitypackage)$/i;

const state = {
  profile: {},
  projects: [],
  currentIndex: -1,
  openedByNavigation: false,
  closingFromRoute: false,
  lastFocusedCard: null,
  baseTitle: document.title,
};

const dom = {
  grid: document.getElementById("projects-grid"),
  aboutText: document.getElementById("about-text"),
  skills: document.getElementById("skills"),
  contactLinks: document.getElementById("contact-links"),
  dialog: document.getElementById("project-dialog"),
  detail: document.getElementById("project-detail"),
  dialogScroll: document.querySelector(".dialog-scroll"),
  counter: document.querySelector(".dialog-counter"),
  navToggle: document.querySelector(".nav-toggle"),
  nav: document.getElementById("site-nav"),
};

/* ---------------------------------------------------------
   Outils
   --------------------------------------------------------- */

/** Crée un élément DOM. Le texte passe toujours par textContent (pas d'injection HTML). */
function el(tag, props, children) {
  const node = document.createElement(tag);
  if (props) {
    for (const key in props) {
      const value = props[key];
      if (value === undefined || value === null || value === false) continue;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key === "dataset") Object.assign(node.dataset, value);
      else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? "" : value);
    }
  }
  if (children) {
    for (const child of children) {
      if (child === null || child === undefined || child === false) continue;
      node.append(child);
    }
  }
  return node;
}

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function list(value) {
  return Array.isArray(value) ? value : [];
}

/** N'accepte que http(s), mailto, et les chemins du site. Refuse javascript: & co. */
function safeUrl(value) {
  const url = text(value);
  if (!url) return "";
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) && !/^(https?:|mailto:)/i.test(url)) return "";
  return url;
}

function isExternal(url) {
  return /^https?:/i.test(url) && !url.startsWith(location.origin);
}

/*
 * Mise en forme légère des textes (sous-ensemble de Markdown) :
 *   ligne vide = nouveau paragraphe, « - » en début de ligne = liste à puces,
 *   **gras**, *italique*, `code`, [texte](lien).
 * Tout est construit en éléments DOM : aucun HTML tapé dans le texte n'est interprété.
 */
const INLINE_PATTERN = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|\*([^*\s](?:[^*]*?[^*\s])?)\*/g;
const LIST_ITEM_PATTERN = /^\s*[-•]\s+(.*)$/;

function inline(line) {
  const nodes = [];
  let last = 0;
  for (const match of line.matchAll(INLINE_PATTERN)) {
    if (match.index > last) nodes.push(line.slice(last, match.index));
    const [whole, bold, code, linkLabel, linkUrl, italic] = match;

    if (bold !== undefined) nodes.push(el("strong", null, inline(bold)));
    else if (code !== undefined) nodes.push(el("code", { text: code }));
    else if (italic !== undefined) nodes.push(el("em", null, inline(italic)));
    else {
      const url = safeUrl(linkUrl);
      const external = isExternal(url);
      nodes.push(url
        ? el("a", { href: url, target: external ? "_blank" : null, rel: external ? "noopener" : null }, inline(linkLabel))
        : whole);
    }
    last = match.index + whole.length;
  }
  if (last < line.length) nodes.push(line.slice(last));
  return nodes;
}

/** Transforme un texte en paragraphes et listes à puces mis en forme. */
function richText(value) {
  const nodes = [];

  for (const chunk of text(value).split(/\n\s*\n/)) {
    let lines = [];
    let items = [];

    const flushParagraph = () => {
      if (!lines.length) return;
      const p = el("p");
      lines.forEach((line, i) => {
        if (i > 0) p.append(el("br"));
        p.append(...inline(line));
      });
      nodes.push(p);
      lines = [];
    };
    const flushList = () => {
      if (!items.length) return;
      nodes.push(el("ul", null, items.map((item) => el("li", null, inline(item)))));
      items = [];
    };

    for (const raw of chunk.split("\n")) {
      const line = raw.trim();
      if (!line) continue;
      const item = raw.match(LIST_ITEM_PATTERN);
      if (item) { flushParagraph(); items.push(item[1].trim()); }
      else { flushList(); lines.push(line); }
    }
    flushParagraph();
    flushList();
  }
  return nodes;
}

function linkButton(link, extraClass) {
  const url = safeUrl(link.url);
  const label = text(link.label);
  if (!url || !label) return null;
  const external = isExternal(url);
  return el("a", {
    class: `btn ${link.primary ? "btn-primary" : ""} ${extraClass || ""}`.trim(),
    href: url,
    target: external ? "_blank" : null,
    rel: external ? "noopener" : null,
    download: !external && DOWNLOAD_EXTENSIONS.test(url) ? true : null,
    text: label,
  });
}

function image(src, alt, opts) {
  const url = safeUrl(src);
  if (!url) return null;
  return el("img", {
    src: url,
    alt: alt || "",
    loading: opts && opts.eager ? "eager" : "lazy",
    decoding: "async",
  });
}

function tags(values) {
  const items = list(values).map(text).filter(Boolean);
  if (!items.length) return null;
  return el("ul", { class: "tags" }, items.map((t) => el("li", { class: "tag", text: t })));
}

async function fetchJson(url) {
  // no-cache : le navigateur revérifie le fichier, donc une modif apparaît sans attendre.
  const response = await fetch(url, { cache: "no-cache" });
  if (!response.ok) throw new Error(`${url} : ${response.status}`);
  return response.json();
}

/* ---------------------------------------------------------
   Profil, à propos, contact
   --------------------------------------------------------- */

function renderProfile(profile) {
  for (const node of document.querySelectorAll("[data-bind]")) {
    const value = text(profile[node.dataset.bind]);
    if (value) node.textContent = value;
  }

  const name = text(profile.name);
  const title = text(profile.title);
  if (name) {
    state.baseTitle = title ? `${name} — ${title}` : name;
    document.title = state.baseTitle;
  }

  const cv = safeUrl(profile.cv);
  for (const link of document.querySelectorAll(".nav-cv, .hero-cv")) {
    if (!cv) continue;
    link.href = cv;
    link.hidden = false;
    if (!isExternal(cv)) link.setAttribute("download", "");
    else { link.target = "_blank"; link.rel = "noopener"; }
  }

  dom.aboutText.replaceChildren(...richText(profile.about));

  const groups = list(profile.skills)
    .filter((g) => text(g.label) && list(g.items).length)
    .map((g) => el("div", { class: "skill-group" }, [el("h3", { text: text(g.label) }), tags(g.items)]));
  dom.skills.replaceChildren(...groups);

  const contacts = list(profile.links)
    .map((l) => linkButton(l))
    .filter(Boolean)
    .map((a) => el("li", null, [a]));
  dom.contactLinks.replaceChildren(...contacts);
  if (!contacts.length) document.getElementById("contact").hidden = true;
}

/* ---------------------------------------------------------
   Cartes projets
   --------------------------------------------------------- */

function projectMeta(project) {
  return [text(project.year), text(project.type)].filter(Boolean).join(" · ");
}

function renderCards(projects) {
  if (!projects.length) {
    dom.grid.replaceChildren(el("p", { class: "state-message", text: "Aucun projet pour le moment." }));
    return;
  }

  const cards = projects.map((project) => {
    const cover = image(project.cover, "");
    // Boutons « principal » sur la carte ; à défaut, le premier bouton valide.
    const validLinks = list(project.links).filter((l) => l && safeUrl(l.url) && text(l.label));
    const primaryLinks = validLinks.filter((l) => l.primary);
    const actions = (primaryLinks.length ? primaryLinks : validLinks.slice(0, 1))
      .map((l) => linkButton(l, "btn-sm"));
    const meta = projectMeta(project);

    return el("article", { class: "card" }, [
      el("div", { class: "card-media" }, [
        cover || el("div", { class: "card-media-empty", text: text(project.title) }),
      ]),
      el("div", { class: "card-body" }, [
        meta ? el("p", { class: "card-meta", text: meta }) : null,
        el("h3", { class: "card-title" }, [
          el("a", { class: "card-link", href: PROJECT_HASH_PREFIX + project.id, text: text(project.title) }),
        ]),
        text(project.tagline) ? el("p", { class: "card-tagline", text: text(project.tagline) }) : null,
        tags(project.tags),
        actions.length ? el("div", { class: "card-actions" }, actions) : null,
      ]),
    ]);
  });

  dom.grid.replaceChildren(...cards);
}

/* ---------------------------------------------------------
   Blocs de contenu d'un projet
   --------------------------------------------------------- */

function videoEmbedUrl(raw) {
  let url;
  try { url = new URL(raw, location.href); } catch { return null; }
  const host = url.hostname.replace(/^(www|m)\./, "");
  let id = null;
  if (host === "youtu.be") id = url.pathname.slice(1);
  else if (host.endsWith("youtube.com")) {
    id = url.searchParams.get("v") || (url.pathname.match(/^\/(?:embed|shorts)\/([\w-]+)/) || [])[1];
  }
  if (id) return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}`;
  if (host === "vimeo.com") {
    const match = url.pathname.match(/^\/(\d+)/);
    if (match) return `https://player.vimeo.com/video/${match[1]}`;
  }
  return null;
}

function caption(value) {
  return text(value) ? el("figcaption", { text: text(value) }) : null;
}

const blockRenderers = {
  text(block) {
    const body = richText(block.body);
    if (!body.length && !text(block.title)) return null;
    return el("section", { class: "block-text prose" }, [
      text(block.title) ? el("h3", { text: text(block.title) }) : null,
      ...body,
    ]);
  },

  image(block) {
    const img = image(block.src, text(block.caption));
    if (!img) return null;
    return el("figure", { class: "block-figure" }, [img, caption(block.caption)]);
  },

  gallery(block) {
    const items = list(block.images)
      .map(safeUrl)
      .filter(Boolean)
      .map((src) => el("a", { href: src, target: "_blank", rel: "noopener" }, [image(src, "")]));
    if (!items.length) return null;
    return el("figure", { class: "block-gallery" }, [
      el("div", { class: "gallery-grid" }, items),
      caption(block.caption),
    ]);
  },

  video(block) {
    const url = safeUrl(block.url);
    if (!url) return null;
    const embed = videoEmbedUrl(url);
    const media = embed
      ? el("iframe", {
          src: embed,
          title: text(block.caption) || "Vidéo",
          loading: "lazy",
          allow: "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen",
          allowfullscreen: true,
        })
      : el("video", { src: url, controls: true, preload: "metadata", playsinline: true });
    return el("figure", { class: "block-figure" }, [media, caption(block.caption)]);
  },

  code(block) {
    const code = typeof block.code === "string" ? block.code.replace(/\s+$/, "") : "";
    if (!code) return null;
    const label = [text(block.title), text(block.language)].filter(Boolean).join(" · ");
    const copyBtn = el("button", { class: "copy-btn", type: "button", text: "Copier" });
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(code);
        copyBtn.textContent = "Copié !";
      } catch {
        copyBtn.textContent = "Échec";
      }
      setTimeout(() => { copyBtn.textContent = "Copier"; }, 1500);
    });
    const grammar = CODE_LANGUAGES[text(block.language).toLowerCase()];
    const pre = el("pre", null, [el("code", { class: grammar ? `language-${grammar}` : null, text: code })]);
    const figure = el("figure", { class: "block-code" }, [
      el("div", { class: "block-code-head" }, [el("span", { text: label || "Code" }), copyBtn]),
      el("div", { class: "code-body" }, [pre]),
    ]);

    const lineCount = code.split("\n").length;
    if (lineCount > CODE_COLLAPSED_LINES) makeCollapsible(figure, pre, lineCount);
    return figure;
  },
};

/* ---------------------------------------------------------
   Extraits de code repliables (aperçu des premières lignes)
   --------------------------------------------------------- */

// Nombre de lignes visibles quand un extrait est replié (le CSS lit la même valeur).
const CODE_COLLAPSED_LINES = 10;

function makeCollapsible(figure, pre, lineCount) {
  const id = `code-${Math.random().toString(36).slice(2, 9)}`;
  pre.id = id;
  figure.classList.add("is-collapsed");
  figure.style.setProperty("--collapsed-lines", CODE_COLLAPSED_LINES);

  const label = el("span", { class: "code-toggle-label" });
  const toggle = el("button", {
    class: "code-toggle",
    type: "button",
    "aria-expanded": "false",
    "aria-controls": id,
  }, [el("span", { class: "code-toggle-arrow", "aria-hidden": "true", text: "▾" }), label]);

  const updateLabel = (expanded) => {
    label.textContent = expanded ? "Réduire" : `${lineCount} lignes`;
    toggle.setAttribute("aria-expanded", String(expanded));
  };
  updateLabel(false);

  toggle.addEventListener("click", () => {
    const expand = figure.classList.contains("is-collapsed");
    animateCode(figure, pre, expand);
    updateLabel(expand);
  });

  figure.append(toggle);
}

/** Anime la hauteur du code entre l'aperçu et le contenu complet. */
function animateCode(figure, pre, expand) {
  const style = getComputedStyle(pre);
  const collapsedHeight = parseFloat(style.paddingTop) + CODE_COLLAPSED_LINES * parseFloat(style.lineHeight);
  const from = pre.getBoundingClientRect().height;
  const to = expand ? pre.scrollHeight : collapsedHeight;

  pre.style.maxHeight = `${from}px`;
  figure.classList.toggle("is-collapsed", !expand);
  void pre.offsetHeight; // applique la hauteur de départ avant d'animer
  pre.style.maxHeight = `${to}px`;

  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    pre.style.maxHeight = ""; // la hauteur repasse sous le contrôle du CSS
    if (!expand) {
      // Après repli d'un long extrait, on remonte au début du bloc s'il est sorti de l'écran.
      const top = figure.getBoundingClientRect().top;
      const viewTop = dom.dialogScroll.getBoundingClientRect().top;
      if (top < viewTop) figure.scrollIntoView({ block: "start", behavior: "smooth" });
    }
  };
  pre.addEventListener("transitionend", finish, { once: true });
  setTimeout(finish, 450); // filet de sécurité si l'animation ne se déclenche pas
}

/* ---------------------------------------------------------
   Coloration syntaxique (Prism, chargé seulement si besoin)
   --------------------------------------------------------- */

// Valeurs acceptées dans le champ « Langage » → grammaire Prism.
const CODE_LANGUAGES = {
  "c#": "csharp",
  "cs": "csharp",
  "csharp": "csharp",
};

let prismLoading = null;

function loadPrism() {
  if (!prismLoading) {
    prismLoading = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "js/vendor/prism.js";
      script.async = true;
      script.onload = () => (window.Prism ? resolve(window.Prism) : reject(new Error("Prism absent")));
      script.onerror = () => reject(new Error("Chargement de Prism impossible"));
      document.head.append(script);
    }).catch((error) => {
      console.warn(error);
      prismLoading = null; // on pourra réessayer à la prochaine ouverture
      return null;
    });
  }
  return prismLoading;
}

async function highlightCode(container) {
  if (!container.querySelector("code[class*='language-']")) return;
  const prism = await loadPrism();
  if (!prism) return; // en cas d'échec, le code reste lisible sans couleurs
  // Requête après chargement : la fiche affichée a pu changer entre-temps.
  for (const node of container.querySelectorAll("code[class*='language-']")) {
    if (!node.dataset.highlighted) {
      prism.highlightElement(node);
      node.dataset.highlighted = "true";
    }
  }
}

function renderBlock(block) {
  const render = block && blockRenderers[block.type];
  return render ? render(block) : null;
}

/* ---------------------------------------------------------
   Fenêtre de détail
   --------------------------------------------------------- */

function renderDetail(project, index) {
  const total = state.projects.length;
  const prev = state.projects[(index - 1 + total) % total];
  const next = state.projects[(index + 1) % total];

  const facts = [
    ["Année", project.year],
    ["Type", project.type],
    ["Rôle", project.role],
    ["Équipe", project.team],
    ["Durée", project.duration],
  ].filter(([, v]) => text(v));

  const links = list(project.links).map((l) => linkButton(l)).filter(Boolean);
  const cover = image(project.cover, "", { eager: true });

  const nav = total > 1
    ? el("nav", { class: "detail-nav", "aria-label": "Autres projets" }, [
        // Avec 2 projets, précédent = suivant : on n'affiche que « Suivant ».
        total > 2
          ? el("a", { class: "prev", href: PROJECT_HASH_PREFIX + prev.id, dataset: { replace: "" } }, [
              el("small", { text: "← Précédent" }), text(prev.title),
            ])
          : null,
        el("a", { class: "next", href: PROJECT_HASH_PREFIX + next.id, dataset: { replace: "" } }, [
          el("small", { text: "Suivant →" }), text(next.title),
        ]),
      ])
    : null;

  const parts = [
    cover ? el("div", { class: "detail-cover" }, [cover]) : null,
    el("header", { class: "detail-header" }, [
      el("h2", { id: "project-title", text: text(project.title) }),
      text(project.tagline) ? el("p", { class: "detail-tagline", text: text(project.tagline) }) : null,
    ]),
    links.length ? el("div", { class: "detail-actions" }, links) : null,
    facts.length
      ? el("dl", { class: "detail-facts" }, facts.map(([k, v]) =>
          el("div", null, [el("dt", { text: k }), el("dd", { text: text(v) })])))
      : null,
    tags(project.tags),
    el("div", { class: "detail-blocks" }, list(project.blocks).map(renderBlock).filter(Boolean)),
    nav,
  ];
  dom.detail.replaceChildren(...parts.filter(Boolean));

  dom.counter.textContent = `${index + 1} / ${total}`;
  document.title = `${text(project.title)} — ${state.baseTitle}`;
}

function preloadNeighbours(index) {
  const total = state.projects.length;
  for (const offset of [-1, 1]) {
    const neighbour = state.projects[(index + offset + total) % total];
    const src = neighbour && safeUrl(neighbour.cover);
    if (src) new Image().src = src;
  }
}

function showProject(index) {
  const project = state.projects[index];
  const switching = dom.dialog.open && state.currentIndex !== index;
  state.currentIndex = index;

  renderDetail(project, index);
  highlightCode(dom.detail);
  dom.dialogScroll.scrollTop = 0;

  if (switching) {
    dom.detail.classList.remove("is-switching");
    void dom.detail.offsetWidth; // relance l'animation
    dom.detail.classList.add("is-switching");
  }

  if (!dom.dialog.open) {
    state.lastFocusedCard = document.activeElement;
    dom.dialog.showModal();
    dom.dialog.querySelector(".dialog-close").focus({ preventScroll: true });
  }
  preloadNeighbours(index);
}

function closeFromRoute() {
  if (!dom.dialog.open) return;
  state.closingFromRoute = true;
  dom.dialog.close();
}

function step(offset) {
  const total = state.projects.length;
  if (total < 2 || state.currentIndex < 0) return;
  const next = state.projects[(state.currentIndex + offset + total) % total];
  // replace : passer d'un projet à l'autre n'empile pas l'historique.
  location.replace(PROJECT_HASH_PREFIX + next.id);
}

/* ---------------------------------------------------------
   Navigation par l'URL (#projet-mon-id)
   --------------------------------------------------------- */

function projectIdFromHash() {
  const hash = decodeURIComponent(location.hash);
  return hash.startsWith(PROJECT_HASH_PREFIX) ? hash.slice(PROJECT_HASH_PREFIX.length) : null;
}

function route(isInitial) {
  const id = projectIdFromHash();
  if (id === null) { closeFromRoute(); return; }

  const index = state.projects.findIndex((p) => p.id === id);
  if (index === -1) { closeFromRoute(); return; }

  if (!dom.dialog.open) state.openedByNavigation = !isInitial;
  showProject(index);
}

function onDialogClose() {
  const fromRoute = state.closingFromRoute;
  state.closingFromRoute = false;
  state.currentIndex = -1;
  document.title = state.baseTitle;

  if (!fromRoute && projectIdFromHash() !== null) {
    // Fermé par l'utilisateur : on retire #projet-… de l'URL.
    if (state.openedByNavigation) history.back();
    else history.replaceState(null, "", location.pathname + location.search);
  }
  if (state.lastFocusedCard && state.lastFocusedCard.focus) {
    state.lastFocusedCard.focus({ preventScroll: true });
  }
}

/* ---------------------------------------------------------
   Événements
   --------------------------------------------------------- */

function bindEvents() {
  window.addEventListener("hashchange", () => route(false));

  dom.dialog.addEventListener("close", onDialogClose);

  // Clic sur le fond assombri = fermer.
  dom.dialog.addEventListener("click", (e) => {
    if (e.target === dom.dialog) dom.dialog.close();
  });

  dom.dialog.addEventListener("click", (e) => {
    const action = e.target.closest("[data-action]");
    if (action) {
      const name = action.dataset.action;
      if (name === "close") dom.dialog.close();
      else if (name === "prev") step(-1);
      else if (name === "next") step(1);
      return;
    }
    const replaceLink = e.target.closest("a[data-replace]");
    if (replaceLink) {
      e.preventDefault();
      location.replace(replaceLink.getAttribute("href"));
    }
  });

  document.addEventListener("keydown", (e) => {
    if (!dom.dialog.open || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
  });

  // Menu mobile
  const setNav = (open) => {
    dom.navToggle.setAttribute("aria-expanded", String(open));
    dom.nav.classList.toggle("is-open", open);
  };
  dom.navToggle.addEventListener("click", () => {
    setNav(dom.navToggle.getAttribute("aria-expanded") !== "true");
  });
  dom.nav.addEventListener("click", (e) => { if (e.target.closest("a")) setNav(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") setNav(false); });
}

/* ---------------------------------------------------------
   Démarrage
   --------------------------------------------------------- */

function normaliseProjects(raw) {
  const seen = new Set();
  return list(raw)
    .filter((p) => p && text(p.title))
    .map((p, i) => {
      let id = text(p.id).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || `projet-${i + 1}`;
      while (seen.has(id)) id += "-2";
      seen.add(id);
      return { ...p, id };
    });
}

function showLoadError(error) {
  console.error(error);
  const local = location.protocol === "file:";
  dom.grid.replaceChildren(el("p", {
    class: "state-message",
    text: local
      ? "Le site doit être ouvert via un serveur (ex. Live Server dans VS Code), pas en double-cliquant sur index.html."
      : "Impossible de charger les projets. Réessaie dans un instant.",
  }));
}

async function init() {
  document.getElementById("year").textContent = String(new Date().getFullYear());
  bindEvents();

  try {
    const [profile, projects] = await Promise.all([
      fetchJson(CONTENT.profile),
      fetchJson(CONTENT.projects),
    ]);
    state.profile = profile || {};
    state.projects = normaliseProjects(projects);
    renderProfile(state.profile);
    renderCards(state.projects);
    route(true);
  } catch (error) {
    showLoadError(error);
  } finally {
    document.body.classList.remove("is-loading");
  }
}

init();

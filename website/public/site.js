const $ = (selector) => document.querySelector(selector);
const all = (selector) => document.querySelectorAll(selector);

const header = $("header");
const menu = $(".menu");
function toggleMenu(open) {
  header.classList.toggle("open", open);
  menu.setAttribute("aria-expanded", String(open));
}
menu.addEventListener("click", () => toggleMenu(!header.classList.contains("open")));
document.addEventListener("click", (event) => {
  if (!event.target.closest(".menu")) toggleMenu(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && header.classList.contains("open")) {
    toggleMenu(false);
    menu.focus();
  }
});
function pinHeader() {
  header.classList.toggle("pinned", window.scrollY > 25);
}
pinHeader();
window.addEventListener("scroll", pinHeader, { passive: true });
const navLinks = [...all("nav a")];
if ("IntersectionObserver" in window) {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const link = navLinks.find((item) => item.hash === "#" + entry.target.id);
        if (entry.isIntersecting) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      }
    },
    { rootMargin: "-18% 0px -60% 0px" },
  );
  navLinks.forEach((link) => observer.observe($(link.hash)));
}
$(".lead + a").addEventListener("click", () => {
  $("#data").open = true;
});

function select(group, selected) {
  for (const item of all("[" + group + "][aria-pressed]")) {
    item.setAttribute("aria-pressed", String(item.getAttribute(group) === selected));
  }
}
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
function fade(element) {
  if (!reduced.matches) element.animate?.([{ opacity: 0.45 }, { opacity: 1 }], { duration: 270 });
}

// The example runs entirely in this page. It never contacts an AI model.
const examples = {
  types: [
    "TypeScript",
    [
      "export type Product = {",
      "  id: string",
      "  name: string",
      "  price: number",
      "  salePrice?: number",
      "}",
    ],
  ],
  style: [
    "CSS",
    [
      ".product {",
      "  display: grid;",
      "  gap: 12px;",
      "  padding: 24px;",
      "  border-radius: 16px;",
      "  background: #171527;",
      "  color: #f2eeff;",
      "}",
      "",
      ".product s {",
      "  color: #b7afcb;",
      "}",
    ],
  ],
  pkg: [
    "JSON",
    [
      "{",
      '  "name": "aurora-shop",',
      '  "version": "1.0.0",',
      '  "private": true,',
      '  "dependencies": {',
      '    "react": "^19.0.0",',
      '    "react-dom": "^19.0.0"',
      "  }",
      "}",
    ],
  ],
};
let decision = "review";
function cardLines() {
  const lines = [
    "import type { Product } from './product'",
    "",
    "type Props = { product: Product }",
    "",
    "export function ProductCard({ product }: Props) {",
    "  const { name, price, salePrice } = product",
    "  return (",
    '    <article className="product">',
    "      <h2>{name}</h2>",
  ];
  if (decision !== "accept") lines.push((decision === "review" ? "-" : "") + "      <span>${price}</span>");
  const changes = [
    "      {salePrice != null ? (",
    "        <p><s>${price}</s> ${salePrice}</p>",
    "      ) : (",
    "        <span>${price}</span>",
    "      )}",
  ];
  if (decision !== "reject") lines.push(...changes.map((line) => (decision === "review" ? "+" : "") + line));
  return [...lines, "      <button>Add to cart</button>", "    </article>", "  )", "}"];
}
function highlight(row, line) {
  const tokens =
    /('[^']*'|"[^"]*"|\b(?:import|from|type|export|function|const|return|null|true)\b|\b(?:ProductCard|Product|Props|number|string)\b|<\/?[\w-]+|\b\d+(?:px)?\b)/g;
  line.split(tokens).forEach((part, index) => {
    if (index % 2 === 0) return row.append(part);
    const tag = /^['"]/.test(part)
      ? "i"
      : /^[A-Z0-9]/.test(part)
        ? "strong"
        : part.startsWith("<")
          ? "u"
          : "b";
    const token = document.createElement(tag);
    token.textContent = part;
    row.append(token);
  });
}
function showFile(file) {
  select("data-file", file);
  const [language, lines] = file === "card" ? ["TypeScript JSX", cardLines()] : examples[file];
  $("#syntax").textContent = language;
  const code = $("#code-area");
  const rows = document.createDocumentFragment();
  let n = 1;
  for (const line of lines) {
    const row = document.createElement("div");
    const changed = /^[+-]/.test(line);
    if (changed) row.className = line.startsWith("+") ? "plus" : "minus";
    row.dataset.n = changed ? line[0] : String(n);
    if (!line.startsWith("-")) n++;
    highlight(row, changed ? line.slice(1) : line);
    rows.append(row);
  }
  code.replaceChildren(rows);
  code.scrollLeft = 0;
  const tabs = $(".tabs");
  const active = tabs.querySelector('[aria-pressed="true"]');
  tabs.scrollLeft = active.offsetLeft - tabs.firstElementChild.offsetLeft - 8;
  fade(code);
}
for (const button of all("[data-file]")) {
  button.addEventListener("click", () => showFile(button.dataset.file));
}
const answer = $("#answer");
const answers = {
  review: answer.textContent,
  accept: "Change accepted. The example now shows the sale price alongside the original price.",
  reject: "Change rejected. The example still shows the original price.",
};
for (const button of all(".decide button")) {
  button.addEventListener("click", () => {
    decision = button.id === "reset" ? "review" : button.id;
    const reviewing = decision === "review";
    answer.textContent = answers[decision];
    $("#reset").hidden = reviewing;
    $("#accept").hidden = $("#reject").hidden = !reviewing;
    $("#diff-file").hidden = !reviewing;
    showFile("card");
    $(reviewing ? "#accept" : "#reset").focus({ preventScroll: true });
  });
}
showFile("card");

const demo = $(".demo");
const expand = $("#expand-demo");
let demoPosition = 0;
function resizeDemo(large) {
  if (large) demoPosition = window.scrollY;
  demo.classList.toggle("large", large);
  expand.setAttribute("aria-label", (expand.title = large ? "Close example" : "Expand example"));
  expand.querySelector("use").setAttribute("href", large ? "#close" : "#expand");
  for (const el of all("header, footer, .skip, .opening, main > section:not(.hero)")) el.inert = large;
  expand.focus({ preventScroll: true });
  if (!large) window.scrollTo({ top: demoPosition, behavior: "instant" });
}
expand.addEventListener("click", () => resizeDemo(!demo.classList.contains("large")));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && demo.classList.contains("large")) resizeDemo(false);
});

const previews = {
  review: ["review.png", "Reviewing TypeScript edits in SXCLAW", "TypeScript · Inline change review"],
  desktop: [
    "workspace.png",
    "C++ workspace with editor and AI sidebar",
    "Desktop development · Project tools",
  ],
  mobile: [
    "mobile.png",
    "Android workspace with Kotlin source and project tools",
    "Android development · Kotlin project",
  ],
};
for (const button of all("[data-mode]")) {
  button.addEventListener("click", () => {
    const mode = button.dataset.mode;
    const [file, alt, caption] = previews[mode];
    select("data-mode", mode);
    $("#preview").alt = alt;
    $("#preview-link").href = $("#preview").src = "/assets/" + file;
    $("#caption").textContent = caption;
    fade($("#preview"));
  });
}
for (const button of all("[data-guide]")) {
  button.addEventListener("click", () => {
    const mode = button.dataset.guide;
    select("data-guide", mode);
    for (const list of all(".guide ol")) list.hidden = list.id !== mode;
  });
}
const viewer = $("#viewer");
$("#preview-link").addEventListener("click", (event) => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || !viewer.showModal) return;
  event.preventDefault();
  viewer.querySelector("a").href = $("#preview").src;
  viewer.querySelector("img").src = $("#preview").src;
  viewer.querySelector("img").alt = $("#preview").alt;
  viewer.showModal();
});
for (const dialog of all("dialog")) {
  dialog.querySelector(".dismiss").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (
      event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom
    )
      dialog.close();
  });
}

// Use the same release catalog as the desktop updater. Never follow an arbitrary URL.
const status = $("#release-status");
const notes = $("#notes");
let release, inFlight;
async function loadRelease() {
  const response = await fetch("/release.json", { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw Error("No release");
  const data = await response.json();
  const match =
    /^\/updates\/windows\/SXCLAW-(?:Setup-)?(\d+\.\d+\.\d+(?:-[\w.-]+)?)-x64(-unsigned)?\.exe$/.exec(
      data.download,
    );
  if (!match || data.version !== match[1] || !Number.isSafeInteger(data.size) || data.size <= 0)
    throw Error("Invalid release");
  const label =
    "Windows x64 · " + (data.size / 1e6).toFixed(1) + " MB" + (match[2] ? " · Unsigned build" : "");
  for (const button of all("[data-download]")) button.href = data.download;
  $("[data-news]").textContent = "New in SXCLAW v" + data.version;
  $("[data-release]").textContent = label;
  status.textContent = "v" + data.version + " · " + label;
  $("#build-number").textContent = "SXCLAW " + data.version;
  $("#release-title").textContent = "SXCLAW " + data.version;
  $("#release-tag").textContent = "Latest";
  $("#release-dialog .kicker").textContent = label;
  if (typeof data.sha256 === "string" && /^[a-f0-9]{64}$/.test(data.sha256)) {
    $("#digest").textContent = data.sha256;
    $(".checksum").hidden = false;
  }
  loadNotes(data);
  return data;
}
function refresh() {
  inFlight ??= loadRelease()
    .catch(() => {
      $("[data-release]").textContent = "Download unavailable · Click download to retry";
      status.textContent = "The Windows installer is unavailable. Use Download to retry.";
      $("[data-news]").textContent = "Check release status";
      $("#release-tag").textContent = "Unavailable";
      renderNotes([status.textContent]);
      return null;
    })
    .then((value) => (release = value))
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}
for (const button of all("[data-download]")) {
  button.addEventListener("click", async (event) => {
    if (release) return;
    event.preventDefault();
    const result = await refresh();
    if (result) window.location.assign(result.download);
    else {
      $("#release-dialog").close();
      location.hash = "download";
      status.focus();
    }
  });
}
function renderNotes(lines) {
  const content = document.createDocumentFragment();
  for (const line of lines) {
    const p = document.createElement("p");
    const text = line.replace(/^[-•*] /, "");
    const split = text.indexOf(" — ");
    if (split > 0 && split < 50) {
      const label = document.createElement("strong");
      label.textContent = text.slice(0, split);
      p.append(label, text.slice(split + 3));
    } else {
      p.textContent = text;
    }
    if (/unsigned/i.test(text)) p.classList.add("warning");
    content.append(p);
  }
  for (const target of [notes, $("#changes")]) {
    target.replaceChildren(content.cloneNode(true));
    target.scrollTop = 0;
  }
}

async function getNotes(data) {
  renderNotes(["Checking for updates…"]);
  try {
    const response = await fetch("/updates/windows/latest.yml", { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw Error();
    const feed = await response.json();
    if (
      feed.version !== data.version ||
      feed.path !== data.download.split("/").pop() ||
      typeof feed.releaseNotes !== "string"
    )
      throw Error();
    const lines = feed.releaseNotes
      .slice(0, 4000)
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines[0]?.startsWith("SXCLAW " + data.version)) lines.shift();
    if (!lines.length) throw Error();
    renderNotes(lines);
    return true;
  } catch {
    renderNotes(["Release notes are unavailable right now. " + status.textContent]);
    return false;
  }
}
let notesRequest;
function loadNotes(data) {
  notesRequest ??= getNotes(data).then((ok) => {
    if (!ok) notesRequest = null;
    return ok;
  });
}
for (const button of all("[data-notes]")) {
  button.addEventListener("click", async () => {
    $("#release-dialog").showModal();
    const data = release || (await refresh());
    if (data) loadNotes(data);
  });
}
const copy = $("#copy-digest");
copy.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("#digest").textContent);
    copy.textContent = "Copied";
  } catch {
    const range = document.createRange();
    range.selectNodeContents($("#digest"));
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    copy.textContent = "Selected";
  }
  setTimeout(() => {
    copy.textContent = "Copy";
  }, 2400);
});
refresh();

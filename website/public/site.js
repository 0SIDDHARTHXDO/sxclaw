const previews = {
  review: [
    "review.png",
    "AI-proposed changes in the central code editor",
    "Review additions and removals in the file you are editing. Accept the change or keep your original code.",
  ],
  desktop: [
    "workspace.png",
    "C++ project open with the file explorer, editor and AI sidebar",
    "Open a C++ or C# project with its files, build actions, debugger controls and AI conversation together.",
  ],
  mobile: [
    "mobile.png",
    "Android Kotlin project open in SXCLAW",
    "Move between Kotlin source, project setup and Android tools in a workspace arranged for mobile development.",
  ],
};
const preview = document.querySelector("#preview");
for (const control of document.querySelectorAll("[data-mode]")) {
  control.addEventListener("click", () => {
    const [file, alt, caption] = previews[control.dataset.mode];
    for (const button of document.querySelectorAll("[data-mode]"))
      button.setAttribute("aria-pressed", String(control === button));
    preview.src = "/assets/" + file;
    preview.alt = alt;
    document.querySelector("#preview-caption").textContent = caption;
    for (const link of document.querySelectorAll("#preview-link,#enlarge"))
      link.href = preview.src;
  });
}
const buttons = document.querySelectorAll("[data-download]");
const status = document.querySelector("#release-status");
let available;
async function refresh() {
  try {
    const response = await fetch("/release.json", {
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error("Unavailable");
    const data = await response.json();
    if (!data.download?.startsWith("/updates/windows/SXCLAW-"))
      throw new Error("Missing download");
    available = true;
    for (const button of buttons) button.href = data.download;
    const details =
      "Windows x64 · v" +
      data.version +
      " · " +
      Math.round(data.size / 1e6) +
      " MB";
    document.querySelector("[data-release]").textContent = details;
    status.textContent =
      details +
      (data.download.endsWith("-unsigned.exe") || data.download.includes("/SXCLAW-Setup-") && data.version.includes("-rc.")
        ? " · Unsigned testing build"
        : "");
  } catch {
    available = false;
    document.querySelector("[data-release]").textContent =
      "Windows x64 · Download currently unavailable";
    status.textContent =
      "The Windows release is currently unavailable. Try again shortly.";
  }
}
for (const button of buttons)
  button.addEventListener("click", async (event) => {
    if (available === true) return;
    event.preventDefault();
    await refresh();
    if (available) window.location.assign(button.href);
    else {
      location.hash = "download";
      status.tabIndex = -1;
      status.focus();
    }
  });
refresh();

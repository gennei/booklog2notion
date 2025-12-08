type Settings = {
  notionToken?: string;
  notionDatabaseId?: string;
};

const form = document.querySelector<HTMLFormElement>("#settings-form");
const tokenInput = document.querySelector<HTMLInputElement>("#token");
const databaseIdInput = document.querySelector<HTMLInputElement>("#databaseId");
const statusEl = document.querySelector<HTMLDivElement>("#status");

function setStatus(message: string, isError = false) {
  if (!statusEl) return;
  statusEl.textContent = message;
  statusEl.style.color = isError ? "#c00" : "#0f7b32";
}

async function loadSettings() {
  const stored: Settings = await chrome.storage.local.get(["notionToken", "notionDatabaseId"]);
  if (tokenInput) tokenInput.value = stored.notionToken ?? "";
  if (databaseIdInput) databaseIdInput.value = stored.notionDatabaseId ?? "";
}

async function saveSettings(event: SubmitEvent) {
  event.preventDefault();
  if (!tokenInput || !databaseIdInput) return;
  const notionToken = tokenInput.value.trim();
  const notionDatabaseId = databaseIdInput.value.trim();
  if (!notionToken || !notionDatabaseId) {
    setStatus("トークンとDB IDは必須です", true);
    return;
  }
  await chrome.storage.local.set({ notionToken, notionDatabaseId });
  setStatus("保存しました");
}

document.addEventListener("DOMContentLoaded", () => {
  loadSettings().catch((err) => console.error("Failed to load settings", err));
});

form?.addEventListener("submit", (event) => {
  saveSettings(event).catch((err) => {
    console.error("Failed to save settings", err);
    setStatus("保存に失敗しました", true);
  });
});

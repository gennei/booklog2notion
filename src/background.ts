type Settings = {
  notionToken?: string;
  notionDatabaseId?: string;
  dryRun?: boolean;
};

type BookData = {
  title: string;
  isbn?: string;
  authors?: string;
  publisher?: string;
  publishYear?: number;
  coverUrl?: string;
  pageUrl: string;
};

type ExtractResponse =
  | { ok: true; data: BookData }
  | { ok: false; error: string };

async function getSettings(): Promise<Settings> {
  return chrome.storage.local.get(["notionToken", "notionDatabaseId", "dryRun"]);
}

async function extractBookData(tabId: number): Promise<ExtractResponse> {
  try {
    const response = await chrome.tabs.sendMessage(tabId, { type: "EXTRACT_BOOK_DATA" });
    return response as ExtractResponse;
  } catch (error) {
    console.error("failed to extract book data", error);
    return { ok: false, error: "コンテンツスクリプトから書誌情報を取得できませんでした" };
  }
}

async function notify(tabId: number, message: string) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: "NOTIFY", message });
  } catch (error) {
    console.error("notify failed", error);
  }
}

function buildProperties(data: BookData) {
  const properties: Record<string, unknown> = {};
  properties["タイトル"] = {
    title: [{ text: { content: data.title || data.pageUrl } }]
  };
  if (data.isbn) {
    properties["ISBN"] = { rich_text: [{ text: { content: data.isbn } }] };
  }
  if (data.authors) {
    const firstAuthor = data.authors.split(",")[0]?.trim();
    if (firstAuthor) {
      properties["著者"] = { select: { name: firstAuthor } };
    }
  }
  if (typeof data.publishYear === "number") {
    properties["出版年"] = { number: data.publishYear };
  }
  if (data.publisher) {
    properties["出版社名"] = { select: { name: data.publisher } };
  }
  if (data.coverUrl) {
    properties["Cover"] = {
      files: [
        {
          name: "cover",
          type: "external",
          external: { url: data.coverUrl }
        }
      ]
    };
  }
  return properties;
}

async function createNotionPage(
  settings: Required<Settings>,
  data: BookData
): Promise<{ ok: true } | { ok: false; message: string }> {
  const properties = buildProperties(data);
  const pagePayload: Record<string, unknown> = {
    parent: { database_id: settings.notionDatabaseId },
    properties
  };
  if (data.coverUrl) {
    pagePayload["cover"] = {
      type: "external",
      external: { url: data.coverUrl }
    };
    pagePayload["icon"] = {
      type: "external",
      external: { url: data.coverUrl }
    };
  }

  try {
    console.info("[booklog2notion] sending request to Notion", pagePayload);
    const res = await fetch("https://api.notion.com/v1/pages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${settings.notionToken}`,
        "Notion-Version": "2022-06-28"
      },
      body: JSON.stringify(pagePayload)
    });
    if (!res.ok) {
      const text = await res.text();
      console.error("[booklog2notion] Notion API error", res.status, text);
      return { ok: false, message: `Notion APIエラー: ${res.status} ${text}` };
    }
    return { ok: true };
  } catch (error) {
    console.error("failed to create notion page", error);
    return { ok: false, message: "Notionへの登録に失敗しました" };
  }
}

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;
  const settings = await getSettings();
  if (!settings.dryRun && (!settings.notionToken || !settings.notionDatabaseId)) {
    await notify(tab.id, "オプションでNotionトークンとDB IDを設定してください");
    chrome.runtime.openOptionsPage();
    return;
  }

  const extracted = await extractBookData(tab.id);
  if (!extracted.ok) {
    await notify(tab.id, extracted.error);
    return;
  }

  if (settings.dryRun) {
    console.info("[booklog2notion] dry run data", extracted.data);
    await notify(
      tab.id,
      `テストモード: Notionに送信しませんでした\n` +
        `タイトル: ${extracted.data.title}\n` +
        `ISBN: ${extracted.data.isbn ?? "-"}\n` +
        `著者: ${extracted.data.authors ?? "-"}`
    );
    return;
  }

  const result = await createNotionPage(
    { notionToken: settings.notionToken!, notionDatabaseId: settings.notionDatabaseId! },
    extracted.data
  );

  if (result.ok) {
    await notify(tab.id, "Notionに登録しました");
  } else {
    await notify(tab.id, result.message);
  }
});

self.addEventListener("install", () => {
  console.info("[booklog2notion] background service worker installed");
});

type BookData = {
  title: string;
  isbn?: string;
  authors?: string;
  publisher?: string;
  publishYear?: number;
  coverUrl?: string;
  pageUrl: string;
};

function queryText(selectors: string[]): string | undefined {
  for (const selector of selectors) {
    const el = document.querySelector<HTMLElement>(selector);
    const text = el?.textContent?.trim();
    if (text) return text;
  }
  return undefined;
}

function textFromMeta(property: string): string | undefined {
  const el = document.querySelector<HTMLMetaElement>(`meta[property="${property}"]`);
  const content = el?.content?.trim();
  return content || undefined;
}

function getTitle(): string | undefined {
  const og = textFromMeta("og:title");
  if (og) return og.replace(/\s*\|.*$/, "").trim();
  const h1 = document.querySelector("h1");
  const text = h1?.textContent?.trim();
  return text || undefined;
}

function getCover(): string | undefined {
  const og = textFromMeta("og:image");
  if (og) return og;
  const img = document.querySelector<HTMLImageElement>("img");
  return img?.src;
}

function extractFromLabeledCell(labels: RegExp[]): string | undefined {
  const ths = Array.from(document.querySelectorAll("th"));
  for (const th of ths) {
    const labelText = th.textContent?.trim() ?? "";
    if (labels.some((re) => re.test(labelText))) {
      const td = th.parentElement?.querySelector("td");
      const value = td?.textContent?.trim();
      if (value) return value;
    }
  }
  // dt/dd形式のラベルにも対応
  const dts = Array.from(document.querySelectorAll("dt"));
  for (const dt of dts) {
    const labelText = dt.textContent?.trim() ?? "";
    if (labels.some((re) => re.test(labelText))) {
      const dd = dt.nextElementSibling;
      const value = dd?.textContent?.trim();
      if (value) return value;
    }
  }
  return undefined;
}

function isValidIsbn10(isbn10: string): boolean {
  if (!/^\d{9}[\dXx]$/.test(isbn10)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    sum += (10 - i) * Number(isbn10[i]);
  }
  const last = isbn10[9].toUpperCase() === "X" ? 10 : Number(isbn10[9]);
  sum += last;
  return sum % 11 === 0;
}

function isbn10To13(isbn10: string): string | undefined {
  if (!isValidIsbn10(isbn10)) return undefined;
  const body = `978${isbn10.slice(0, 9)}`; // 12 digits
  let sum = 0;
  for (let i = 0; i < body.length; i += 1) {
    const digit = Number(body[i]);
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  const check = (10 - (sum % 10)) % 10;
  return `${body}${check}`;
}

function sanitizeIsbn(raw?: string): string | undefined {
  if (!raw) return undefined;
  // ()や全角スペースなどノイズを除去
  const cleaned = raw.replace(/[^\dXx-]/g, "").replace(/-/g, "").trim();
  if (!cleaned) return undefined;
  // 10桁は可能なら13桁へ変換
  if (cleaned.length === 10) {
    const converted = isbn10To13(cleaned);
    if (converted) return converted;
    return cleaned;
  }
  // 13桁のみ採用
  if (cleaned.length === 13) return cleaned;
  // 中に10桁/13桁が含まれていればそれを採用
  const match = cleaned.match(/(\d{13}|\d{9}[0-9Xx])/);
  if (match) return match[1];
  return undefined;
}

function extractIsbn(): string | undefined {
  // 1) URLスラッグ優先（例: /item/1/410354953X）
  const slug = location.pathname.split("/").filter(Boolean).pop();
  const slugMatch = slug?.match(/([\dXx]{10,13})/);
  if (slugMatch) {
    const normalized = sanitizeIsbn(slugMatch[1]);
    if (normalized) return normalized;
  }

  // 2) ラベルやDOMから
  const candidates = [
    extractFromLabeledCell([/ISBN/i]),
    queryText([
      '[itemprop="isbn"]',
      '[id*="isbn"]',
      '.isbn',
      '#item-area .item-info-description li span:nth-child(2)',
      '#item-area > div.item-caption-area > div > p:nth-child(2)'
    ])
  ].filter(Boolean) as string[];

  // 3) ページ全体のテキスト
  const bodyText = document.body?.innerText;
  if (bodyText) {
    const nearIsbn = bodyText.match(/ISBN[^0-9Xx]*([\dXx-]{10,20})/i);
    if (nearIsbn) candidates.push(nearIsbn[1]);
    const digits13 = bodyText.match(/\b[\dXx-]{13,17}\b/);
    if (digits13) candidates.push(digits13[0]);
    const digits10 = bodyText.match(/\b[\dXx-]{10,13}\b/);
    if (digits10) candidates.push(digits10[0]);
  }

  for (const c of candidates) {
    const normalized = sanitizeIsbn(c);
    if (normalized) return normalized;
  }
  return undefined;
}

function parsePublishYear(raw?: string): number | undefined {
  if (!raw) return undefined;
  const match = raw.match(/(\d{4})/);
  if (match) return Number(match[1]);
  return undefined;
}

function normalizeAuthors(raw?: string): string | undefined {
  if (!raw) return undefined;
  const parts = raw
    .split(/[、,／/]/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) return undefined;
  return parts.join(", ");
}

function extractBookData(): BookData | null {
  const title = getTitle();
  if (!title) return null;

  const isbn = extractIsbn();
  const authorRaw =
    extractFromLabeledCell([/著者|作者|著/]) ||
    queryText([
      '[itemprop="author"]',
      '.author',
      '.book_author',
      '#item-area > div.inner > div.item-info-area > div.item-info-author > div > a'
    ]);
  const publisherRaw =
    extractFromLabeledCell([/出版社|出版/]) ||
    queryText([
      '[itemprop="publisher"]',
      '.publisher',
      '.book_publisher',
      '#item-area > div.inner > div.item-info-area > div.item-info-description.clearFix > ul > li:nth-child(2) > span:nth-child(1)'
    ]);
  const publishDateRaw =
    extractFromLabeledCell([/出版日|発売日|出版年月|出版年/]) ||
    queryText(['[itemprop="datePublished"]', '.publish_date', '.book_published']);

  const publishYear =
    parsePublishYear(publishDateRaw) ||
    parsePublishYear(document.body?.innerText);

  const data: BookData = {
    title,
    isbn,
    authors: normalizeAuthors(authorRaw),
    publisher: publisherRaw,
    publishYear,
    coverUrl: getCover(),
    pageUrl: location.href
  };
  return data;
}

function handleNotify(message: string) {
  alert(message);
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "EXTRACT_BOOK_DATA") {
    const data = extractBookData();
    if (!data) {
      sendResponse({ ok: false, error: "書誌情報を取得できませんでした" });
      return;
    }
    sendResponse({ ok: true, data });
  }
  if (message?.type === "NOTIFY") {
    handleNotify(message.message ?? "");
    sendResponse({ ok: true });
  }
});

console.info("[booklog2notion] content script loaded");

/**
 * XHS Scraper — server.js
 * Deploy on Render.com
 * 
 * Local test:
 *   npm install
 *   npx playwright install chromium --with-deps
 *   node server.js
 */

const express  = require("express");
const cors     = require("cors");
const path     = require("path");
const fs       = require("fs");
const { chromium } = require("playwright");

const app  = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand  = (a, b) => Math.random() * (b - a) + a;

function extractId(url) {
  const patterns = [
    /xiaohongshu\.com\/explore\/([a-f0-9]+)/,
    /xiaohongshu\.com\/discovery\/item\/([a-f0-9]+)/,
    /\/([a-f0-9]{24})/,
  ];
  for (const p of patterns) {
    const m = url.match(p);
    if (m) return m[1];
  }
  return url.trim();
}

// ─────────────────────────────────────────────────────────────────────────────
// Scraping logic
// ─────────────────────────────────────────────────────────────────────────────
async function scrapeAll(urls, cookies = []) {
  const browser = await chromium.launch({
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",       // important on Render (low /dev/shm)
      "--disable-gpu",
      "--disable-blink-features=AutomationControlled",
    ],
  });

  const context = await browser.newContext({
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
      "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    locale: "zh-CN",
    viewport: { width: 1280, height: 800 },
    extraHTTPHeaders: { "Accept-Language": "zh-CN,zh;q=0.9" },
  });

  if (cookies.length) await context.addCookies(cookies);

  const page = await context.newPage();
  await page.addInitScript(
    "Object.defineProperty(navigator,'webdriver',{get:()=>undefined})"
  );

  const results = [];

  for (const rawUrl of urls) {
    const trimmed = rawUrl.trim();
    if (!trimmed) continue;

    const postId = extractId(trimmed);
    const url    = `https://www.xiaohongshu.com/explore/${postId}`;

    try {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25000 });
      await sleep(rand(2000, 3200));

      const get = async (sel) => {
        try { return (await page.$eval(sel, (el) => el.innerText)).trim(); }
        catch { return ""; }
      };

      const [title, description, author, published, likes, collects, comments] =
        await Promise.all([
          get("#detail-title"),
          get("#detail-desc"),
          get(".author-container .username"),
          get(".date"),
          get(".like-wrapper .count"),
          get(".collect-wrapper .count"),
          get(".chat-wrapper .count"),
        ]);

      const tags = await page
        .$$eval(".tag", (els) => els.map((e) => e.innerText.trim()))
        .catch(() => []);

      const images = await page
        .$$eval(".swiper-slide img", (imgs) =>
          imgs.map((i) => i.src).filter(Boolean).slice(0, 6)
        )
        .catch(() => []);

      const avatar = await page
        .$eval(".author-container .avatar img", (el) => el.src)
        .catch(() => "");

      results.push({
        status: "ok",
        id: postId,
        url,
        title,
        description,
        author,
        avatar,
        published,
        likes,
        collects,
        comments,
        tags,
        images,
        scraped_at: new Date().toISOString(),
      });

      console.log(`  ✓ [${results.length}] ${title.slice(0, 50)}`);
    } catch (err) {
      results.push({ status: "error", url: trimmed, error: err.message });
      console.log(`  ✗ ${trimmed} — ${err.message}`);
    }

    await sleep(rand(800, 1600));
  }

  await browser.close();
  return results;
}

// ─────────────────────────────────────────────────────────────────────────────
// Routes
// ─────────────────────────────────────────────────────────────────────────────
app.get("/api/status", (req, res) => {
  res.json({ status: "running", platform: "render" });
});

app.post("/api/scrape", async (req, res) => {
  const { urls = [], cookies = [] } = req.body;
  const cleaned = urls.map((u) => u.trim()).filter(Boolean);

  if (!cleaned.length) {
    return res.status(400).json({ error: "Koi URL nahi di" });
  }

  console.log(`\n[SCRAPE] ${cleaned.length} URLs receive hue`);

  try {
    const results = await scrapeAll(cleaned, cookies);
    const ok = results.filter((r) => r.status === "ok").length;
    console.log(`[DONE] ${ok}/${cleaned.length} success\n`);
    res.json({ results });
  } catch (err) {
    console.error("[ERROR]", err.message);
    res.status(500).json({ error: err.message });
  }
});

// Fallback → serve index.html
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

// ─────────────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n${"─".repeat(50)}`);
  console.log(`  XHS Scraper running on port ${PORT}`);
  console.log(`${"─".repeat(50)}\n`);
});

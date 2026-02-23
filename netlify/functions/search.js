const https = require('https');

exports.handler = async (event) => {
  const q = event.queryStringParameters?.q;
  if (!q) return json(400, { error: 'No query', results: [] });

  try {
    // Try DDG instant answer API first (free, no scraping needed)
    const ddgData = await ddgInstant(q);
    
    // Also scrape HTML for web results
    let webResults = [];
    try {
      const html = await ddgHTML(q);
      webResults = parseHTML(html);
    } catch(e) {}

    // Combine: instant results + web results
    const results = [...webResults];

    return json(200, { results, query: q, instant: ddgData });
  } catch(e) {
    return json(500, { error: e.message, results: [], stack: e.stack });
  }
};

// DDG Instant Answer API — returns JSON directly, no scraping
function ddgInstant(q) {
  return httpsGet(`https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`);
}

// DDG HTML scrape for organic results
function ddgHTML(q) {
  return new Promise((resolve, reject) => {
    const params = `q=${encodeURIComponent(q)}&kl=wt-wt&kp=-1&k1=-1&kaf=1`;
    const options = {
      hostname: 'html.duckduckgo.com',
      path: `/html/?${params}`,
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.5',
        'Accept-Encoding': 'identity',
        'DNT': '1',
        'Connection': 'keep-alive',
        'Upgrade-Insecure-Requests': '1',
      }
    };
    const req = https.request(options, res => {
      if ([301,302,303,307,308].includes(res.statusCode) && res.headers.location) {
        // Follow redirect
        httpsGetRaw(res.headers.location).then(resolve).catch(reject);
        return;
      }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });
    req.on('error', reject);
    req.end();
  });
}

function httpsGetRaw(url) {
  return new Promise((resolve, reject) => {
    https.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36',
        'Accept': 'text/html',
      }
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    }).on('error', reject);
  });
}

function httpsGet(url) {
  return new Promise((resolve, reject) => {
    https.get(url, {
      headers: { 'User-Agent': 'Woosh/1.0' }
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch(e) { resolve({}); }
      });
    }).on('error', reject);
  });
}

function parseHTML(html) {
  const results = [];
  if (!html) return results;

  // Multiple regex patterns to handle DDG HTML variations
  const patterns = [
    // Standard pattern
    { link: /class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g,
      snip: /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g,
      url:  /class="result__url"[^>]*>([\s\S]*?)<\/span>/g },
    // Alternate pattern (DDG sometimes changes classes)  
    { link: /class="result-link"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g,
      snip: /class="result-snippet"[^>]*>([\s\S]*?)<\/(?:a|div|p)>/g,
      url:  /class="result-url"[^>]*>([\s\S]*?)<\/(?:span|div)>/g },
  ];

  for (const pat of patterns) {
    const snippets = [], displayUrls = [];
    let m;
    const snipCopy = new RegExp(pat.snip.source, pat.snip.flags);
    const urlCopy = new RegExp(pat.url.source, pat.url.flags);
    while ((m = snipCopy.exec(html)) !== null) snippets.push(strip(m[1]));
    while ((m = urlCopy.exec(html)) !== null) displayUrls.push(strip(m[1]).trim());

    const linkCopy = new RegExp(pat.link.source, pat.link.flags);
    let i = 0;
    while ((m = linkCopy.exec(html)) !== null && results.length < 10) {
      let url = m[1];
      const title = strip(m[2]);
      if (url.includes('uddg=')) {
        try { url = decodeURIComponent(url.split('uddg=')[1].split('&')[0]); } catch(e) {}
      }
      if (!title || title.length < 3) { i++; continue; }
      if (url.includes('duckduckgo.com')) { i++; continue; }
      if (!url.startsWith('http')) url = 'https://' + url;
      results.push({ title, url, snippet: snippets[i] || '', displayUrl: displayUrls[i] || url });
      i++;
    }
    if (results.length > 0) break;
  }

  return results;
}

function strip(html) {
  return (html || '')
    .replace(/<b>/gi,'').replace(/<\/b>/gi,'')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>')
    .replace(/&quot;/g,'"').replace(/&#039;/g,"'").replace(/&nbsp;/g,' ')
    .replace(/\s+/g,' ').trim();
}

function json(status, body) {
  return {
    statusCode: status,
    headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
    body: JSON.stringify(body)
  };
}
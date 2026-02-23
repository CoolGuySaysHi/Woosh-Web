const https = require('https');

exports.handler = async (event) => {
  const q = event.queryStringParameters?.q;
  if (!q) return { statusCode: 400, body: JSON.stringify({ error: 'No query' }) };

  try {
    const html = await ddgFetch(q);
    const results = parseResults(html);
    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=300'
      },
      body: JSON.stringify({ results, query: q })
    };
  } catch(e) {
    return { statusCode: 500, body: JSON.stringify({ error: e.message, results: [] }) };
  }
};

function ddgFetch(q) {
  return new Promise((resolve, reject) => {
    const body = `q=${encodeURIComponent(q)}&b=&kl=wt-wt&kp=-1&k1=-1`;
    const options = {
      hostname: 'html.duckduckgo.com',
      path: '/html/',
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(body),
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Origin': 'https://html.duckduckgo.com',
        'Referer': 'https://html.duckduckgo.com/',
      }
    };
    const req = https.request(options, res => {
      // Handle redirect
      if (res.statusCode === 301 || res.statusCode === 302) {
        return reject(new Error(`Redirect: ${res.headers.location}`));
      }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

function parseResults(html) {
  const results = [];

  // Extract all result links
  const linkRe = /<a\s+class="result__a"\s+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  const snippetRe = /<a\s[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;
  const urlRe = /<span\s[^>]*class="result__url"[^>]*>([\s\S]*?)<\/span>/g;

  const snippets = [], displayUrls = [];
  let m;
  while ((m = snippetRe.exec(html)) !== null) snippets.push(strip(m[1]));
  while ((m = urlRe.exec(html)) !== null) displayUrls.push(strip(m[1]).trim());

  let i = 0;
  while ((m = linkRe.exec(html)) !== null && results.length < 10) {
    let url = m[1];
    const title = strip(m[2]);

    // DDG wraps urls — decode them
    if (url.includes('uddg=')) {
      try { url = decodeURIComponent(url.split('uddg=')[1].split('&')[0]); } catch(e) {}
    }
    if (!title || !url.startsWith('http') || url.includes('duckduckgo.com')) { i++; continue; }

    results.push({
      title,
      url,
      snippet: snippets[i] || '',
      displayUrl: displayUrls[i] || url
    });
    i++;
  }
  return results;
}

function strip(html) {
  return (html || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
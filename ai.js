const https = require('https');

// Simple server-side proxy to OpenAI Chat Completions.
// Expects POST JSON: { messages: [ {role, content}, ... ], max_tokens? }
// Requires OPENAI_API_KEY environment variable set in Netlify.

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return json(405, { error: 'Method not allowed' });
  }

  let body = {};
  try { body = JSON.parse(event.body || '{}'); } catch(e) { return json(400, { error: 'Invalid JSON' }); }

  // Use GROQ API key (set GROQ_API_KEY in Netlify site env)
  const key = process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY;
  if (!key) return json(500, { error: 'Server missing GROQ_API_KEY. Set env var in Netlify.' });

  const payload = {
    model: body.model || 'llama-3.3-70b-versatile',
    messages: body.messages || [],
    max_tokens: body.max_tokens || 300,
    temperature: typeof body.temperature === 'number' ? body.temperature : 0.2,
  };

  try {
    const res = await openaiRequest(payload, key);
    const reply = res?.choices?.[0]?.message?.content || '';
    if (!reply) {
      // Groq returned something but no text — log the full response
      return json(200, { reply: '', error: 'No content in response', raw: res });
    }
    return json(200, { reply, raw: res });
  } catch (e) {
    return json(500, { error: e.message || 'Unknown error' });
  }
};

function openaiRequest(payload, key) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload);
    const options = {
      hostname: 'api.groq.com',
      path: '/openai/v1/chat/completions',
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${key}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data)
      }
    };

    const req = https.request(options, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          resolve(parsed);
        } catch (err) { reject(err); }
      });
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

function json(status, body) {
  return {
    statusCode: status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type'
    },
    body: JSON.stringify(body)
  };
}
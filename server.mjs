import http from 'node:http';
import { URL } from 'node:url';

const PORT = process.env.PORT || 3000;
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8'
};

const send = (res, status, obj) => {
  res.writeHead(status, headers);
  res.end(JSON.stringify(obj));
};

async function getJSON(url) {
  const r = await fetch(url, {
    headers: { 'User-Agent': 'EduLandProxy/1.0' }
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function search(q) {
  const query = encodeURIComponent(q);
  const tasks = [
    getJSON(`https://api.crossref.org/works?query=${query}&rows=5`)
      .then(x => (x.message.items || []).map(i => ({
        title: (i.title || [])[0],
        url: i.URL,
        year: i.created?.['date-parts']?.[0]?.[0],
        source: 'Crossref'
      }))),
    getJSON(`https://api.openalex.org/works?search=${query}&per-page=5`)
      .then(x => (x.results || []).map(i => ({
        title: i.title,
        url: i.doi || i.id,
        year: i.publication_year,
        source: 'OpenAlex'
      }))),
    getJSON(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${query}&format=json&origin=*`)
      .then(x => (x.query?.search || []).slice(0, 5).map(i => ({
        title: i.title,
        url: `https://en.wikipedia.org/wiki/${encodeURIComponent(i.title.replaceAll(' ', '_'))}`,
        description: i.snippet,
        source: 'Wikipedia'
      })))
  ];

  const settled = await Promise.allSettled(tasks);
  const sources = settled.map((s, i) => ({
    name: ['Crossref', 'OpenAlex', 'Wikipedia'][i],
    ok: s.status === 'fulfilled',
    error: s.status === 'rejected' ? String(s.reason?.message || 'Failed') : ''
  }));

  const results = settled.flatMap(s => s.status === 'fulfilled' ? s.value : []);
  return { results, sources, successful: sources.filter(s => s.ok).length };
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, headers);
    return res.end();
  }

  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === '/health') {
    return send(res, 200, { ok: true, service: 'EduLand proxy' });
  }

  if (url.pathname === '/api/search') {
    const q = (url.searchParams.get('q') || '').trim();
    if (q.length < 2) return send(res, 400, { error: 'Query too short' });

    try {
      return send(res, 200, { query: q, ...(await search(q)) });
    } catch (e) {
      return send(res, 502, { error: e.message });
    }
  }

  return send(res, 404, { error: 'Not found' });
});

server.listen(PORT, '0.0.0.0', () =>
  console.log(`EduLand proxy listening on ${PORT}`)
);

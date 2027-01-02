/* Website only. Downloads the models that the offline page carries inside itself, then cuts the page's own connection. */
const site = {
  parts: null,
  async load(progress) {
    const all = JSON.parse(text('site-files')), ids = Object.keys(all).filter(id => navigator.gpu || !id.startsWith('ort-gpu-')), got = {}; // no WebGPU, no need for its runtime
    let told;
    const mb = n => Math.round(n / 1e6), total = ids.reduce((n, id) => n + all[id].size, 0), tell = () => { const now = mb(ids.reduce((n, id) => n + (got[id] || 0), 0)); if (now !== told) progress(told = now, mb(total)); };
    const once = async id => {
      const { url, size } = all[id], out = new Uint8Array(size), r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`);
      const body = r.body.getReader(); got[id] = 0;
      for (;;) { const { done, value } = await body.read(); if (done) break; out.set(value, got[id]); got[id] += value.length; tell(); }
      if (got[id] !== size) throw new Error(`${url}: ${got[id]} of ${size} bytes`); return out;
    };
    const keep = async id => { for (let t = 1; ; t++) try { return await once(id); } catch (e) { if (t === 3) throw e; await new Promise(r => setTimeout(r, 1000 * t)); } };
    const open = u => new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip')));
    tell(); const parts = {};
    await Promise.all(ids.map(async id => { const u = await keep(id); parts[id] = /js$/.test(id) ? await open(u).text() : id === 'net-depth' ? new Uint8Array(await open(u).arrayBuffer()) : u; })); // the worker unzips the rest itself
    const lock = document.createElement('meta'); lock.httpEquiv = 'Content-Security-Policy'; lock.content = "connect-src 'none'"; document.head.append(lock); // from here on, nothing can be sent or fetched
    this.parts = parts;
  }
};

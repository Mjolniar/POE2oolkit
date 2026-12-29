'use strict';
// A time limit for web requests. A request with no answer in the limit fails with "No answer in 30 seconds."
//   limitFetch(fetchFn, ms) -> fetch(url, opt)
// The answer has ok, status, url, headers, text(), json() and arrayBuffer(). Reading a text or a JSON body has the
// same limit. arrayBuffer reads a download in parts, and each part has the limit: a slow large file still arrives.
const LIMIT = 30000;

function limitFetch(fetchFn, ms) {
  const limit = ms || LIMIT;
  return async function limited(url, opt) {
    const ctl = new AbortController();
    const within = (job) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('No answer in ' + Math.round(limit / 1000) + ' seconds.'));
        try { ctl.abort(); } catch (_) { /* it has ended */ }
      }, limit);
      job.then((v) => { clearTimeout(timer); resolve(v); }, (e) => { clearTimeout(timer); reject(e); });
    });
    const res = await within(Promise.resolve(fetchFn(url, Object.assign({}, opt, { signal: ctl.signal }))));
    return {
      ok: res.ok, status: res.status, url: res.url, headers: res.headers,
      text: () => within(res.text()),
      json: () => within(res.json()),
      async arrayBuffer() {
        if (!res.body || !res.body.getReader) return within(res.arrayBuffer());
        const reader = res.body.getReader();
        const parts = [];
        for (;;) {
          const { done, value } = await within(reader.read());
          if (done) break;
          parts.push(Buffer.from(value));
        }
        const all = Buffer.concat(parts);
        return all.buffer.slice(all.byteOffset, all.byteOffset + all.byteLength);
      }
    };
  };
}

module.exports = { limitFetch, LIMIT };

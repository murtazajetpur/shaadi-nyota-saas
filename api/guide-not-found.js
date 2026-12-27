export default {
  fetch() {
    return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><title>Guide not found | Shaadi Nyota</title><h1>Guide not found</h1><a href="/">Back to Shaadi Nyota</a></html>', {
      status: 404,
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'noindex, nofollow' },
    });
  },
};

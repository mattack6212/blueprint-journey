// netlify/edge-functions/member-gate.js
//
// Server-side lock for member pages.
//
// The old lock lived only in the browser (js/auth.js), so anyone could open
// a lesson page, or read its HTML, without logging in. This edge function
// runs on Netlify before the page is sent. It lets the request through only
// when the visitor has a valid Netlify Identity login cookie (nf_jwt), which
// the Identity widget sets when a member logs in. Everyone else is sent to
// the login page, which sends them back to the page they wanted afterwards.

function loginRedirect(url) {
  const login = new URL('/login.html', url);
  login.searchParams.set('next', url.pathname + url.search);
  return new Response(null, {
    status: 302,
    headers: { Location: login.toString(), 'Cache-Control': 'no-store' }
  });
}

function tokenExpired(token) {
  try {
    let part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    while (part.length % 4) part += '=';
    const payload = JSON.parse(atob(part));
    return !payload.exp || payload.exp * 1000 <= Date.now();
  } catch (_err) {
    return true;
  }
}

export default async (request, context) => {
  const url = new URL(request.url);
  const token = context.cookies.get('nf_jwt');

  if (!token || tokenExpired(token)) return loginRedirect(url);

  // Ask Netlify Identity whether the token is real. Fail closed.
  try {
    const check = await fetch(new URL('/.netlify/identity/user', url), {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!check.ok) return loginRedirect(url);
  } catch (_err) {
    return loginRedirect(url);
  }

  const response = await context.next();
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'private, no-store');
  return new Response(response.body, { status: response.status, headers });
};

export const config = {
  path: [
    '/dashboard',
    '/dashboard.html',
    '/lesson',
    '/lesson.html',
    '/education',
    '/education/*',
    '/research',
    '/research/*',
    '/quickstart',
    '/quickstart/*',
    '/getting-to-2500',
    '/getting-to-2500/*',
    '/start',
    '/start/*',
    // Lesson infographics and lesson text that live outside the lesson folders
    '/images/your-savings/*'
  ]
};

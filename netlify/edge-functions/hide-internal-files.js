// netlify/edge-functions/hide-internal-files.js
//
// The site publishes the whole repository folder, so files that were only
// meant for the server (the Coach prompt, the serverless function code and
// the build files) could be opened by anyone who typed their address.
// This answers those addresses with "not found" instead.
//
// The email templates under /email-templates/ stay public on purpose:
// Netlify Identity reads them from the site when it sends emails.

export default async () =>
  new Response('Not found', {
    status: 404,
    headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }
  });

export const config = {
  path: [
    '/netlify',
    '/netlify/*',
    '/netlify.toml',
    '/package.json',
    '/package-lock.json',
    '/.gitignore'
  ]
};

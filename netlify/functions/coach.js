// netlify/functions/coach.js
//
// Foundation Financial — Coach chatbot serverless function
//
// Receives messages from the floating chat widget, calls the
// Anthropic Claude API with the Coach system prompt, returns
// the response.
//
// Environment variables required (set in Netlify dashboard):
//   ANTHROPIC_API_KEY   — your Anthropic API key
//
// The system prompt is loaded from a sibling file so it can
// be edited without redeploying code.

const fs = require('fs');
const path = require('path');

// Load the system prompt once at cold start.
let SYSTEM_PROMPT = '';
try {
  SYSTEM_PROMPT = fs.readFileSync(
    path.join(__dirname, 'coach-system-prompt.md'),
    'utf8'
  );
} catch (err) {
  console.error('Failed to load coach-system-prompt.md:', err);
}

// CORS headers — only the site itself may call Coach from a browser.
const SITE_ORIGIN = process.env.URL || 'https://learn.foundationfinancial.community';
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': SITE_ORIGIN,
  'Vary': 'Origin',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json'
};

exports.handler = async (event, context) => {
  // Handle CORS preflight.
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }

  // Only accept POST.
  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      headers: CORS_HEADERS,
      body: JSON.stringify({ error: 'Method not allowed' })
    };
  }

  // Members only. Netlify checks the Identity login token sent in the
  // Authorization header and fills in clientContext.user when it is valid.
  const user = context && context.clientContext && context.clientContext.user;
  if (!user) {
    return {
      statusCode: 401,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        error: 'Coach is for Blueprint Journey members. Please log in to chat with Coach.'
      })
    };
  }

  // Verify API key is configured.
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error('ANTHROPIC_API_KEY environment variable not set');
    return {
      statusCode: 500,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        error: 'Coach is temporarily unavailable. Please try again later.'
      })
    };
  }

  // Parse the incoming body.
  let payload;
  try {
    payload = JSON.parse(event.body);
  } catch (err) {
    return {
      statusCode: 400,
      headers: CORS_HEADERS,
      body: JSON.stringify({ error: 'Invalid request body' })
    };
  }

  const { messages } = payload;

  // Basic validation.
  if (!Array.isArray(messages) || messages.length === 0) {
    return {
      statusCode: 400,
      headers: CORS_HEADERS,
      body: JSON.stringify({ error: 'messages array required' })
    };
  }

  // Cap conversation length to prevent abuse / runaway costs.
  // Most coaching conversations should resolve in <20 turns.
  if (messages.length > 40) {
    return {
      statusCode: 400,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        error: 'This conversation has gotten long. Please start a fresh chat or schedule a coaching call at https://learn.foundationfinancial.community/coaching/.'
      })
    };
  }

  // Sanity-check message shape and length.
  for (const m of messages) {
    if ((m.role !== 'user' && m.role !== 'assistant') || !m.content) {
      return {
        statusCode: 400,
        headers: CORS_HEADERS,
        body: JSON.stringify({ error: 'Each message needs role and content' })
      };
    }
    if (typeof m.content !== 'string') {
      return {
        statusCode: 400,
        headers: CORS_HEADERS,
        body: JSON.stringify({ error: 'Each message must be text' })
      };
    }
    if (m.content.length > 4000) {
      return {
        statusCode: 400,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          error: 'That message is too long. Try breaking it into a shorter question.'
        })
      };
    }
  }

  // Call the Anthropic API.
  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        // claude-sonnet-4-5 was retired on Nov 30, 2026, which is why every
        // Coach reply failed after that date. Sonnet 5.6 always thinks before
        // answering, so effort stays low for quick chat answers and
        // max_tokens leaves room for both the thinking and the reply.
        model: 'claude-sonnet-5-6',
        max_tokens: 4096,
        output_config: { effort: 'low' },
        system: SYSTEM_PROMPT,
        messages: messages
      })
    });

    if (!response.ok) {
      const errorBody = await response.text();
      console.error('Anthropic API error:', response.status, errorBody);
      return {
        statusCode: 502,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          error: 'Coach is having trouble right now. Please try again in a moment.'
        })
      };
    }

    const data = await response.json();

    // The model can decline a request; give the member a friendly answer.
    if (data.stop_reason === 'refusal') {
      return {
        statusCode: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          reply: "I can't help with that one here. For questions about your own situation, a coaching call is the best next step."
        })
      };
    }

    // Extract the text content from the response.
    const textBlocks = (data.content || []).filter(b => b.type === 'text');
    const reply = textBlocks.map(b => b.text).join('\n').trim();

    if (!reply) {
      return {
        statusCode: 502,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          error: 'Coach did not return a response. Please try again.'
        })
      };
    }

    return {
      statusCode: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({ reply })
    };
  } catch (err) {
    console.error('Coach function error:', err);
    return {
      statusCode: 500,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        error: 'Something went wrong. Please try again in a moment.'
      })
    };
  }
};

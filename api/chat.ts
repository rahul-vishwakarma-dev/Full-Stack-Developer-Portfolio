import type { VercelRequest, VercelResponse } from '@vercel/node';

// Proxy for the portfolio chatbot. The browser builds the prompt and tools
// (frontend/src/lib/chat-agent.ts); this function only adds the Groq key,
// which must never ship in the client bundle.

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const MODEL = 'openai/gpt-oss-120b';
const MAX_MESSAGES = 40;
const MAX_TOKENS = 1000;

// Only the portfolio itself (and local dev) may use this endpoint.
const ALLOWED_ORIGIN = /^https:\/\/(rahul-vishwakarma-portfolio(-[a-z0-9-]+)?\.vercel\.app)$|^http:\/\/localhost(:\d+)?$/;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const origin = req.headers.origin;
  if (origin && !ALLOWED_ORIGIN.test(origin)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'GROQ_API_KEY not configured' });
  }

  const { messages, tools, tool_choice, temperature, max_tokens, reasoning_effort } = req.body ?? {};
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'messages array is required' });
  }

  const body: Record<string, unknown> = {
    model: MODEL,
    messages: messages.slice(-MAX_MESSAGES),
    temperature: typeof temperature === 'number' ? temperature : 0.5,
    max_tokens: Math.min(Number(max_tokens) || MAX_TOKENS, MAX_TOKENS),
  };
  if (reasoning_effort) body.reasoning_effort = reasoning_effort;
  if (Array.isArray(tools)) {
    body.tools = tools;
    if (tool_choice) body.tool_choice = tool_choice;
  }

  try {
    const groqRes = await fetch(GROQ_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const text = await groqRes.text();
    if (!groqRes.ok) console.error('Groq API error:', groqRes.status, text.slice(0, 500));
    // Pass Groq's status through so the client's 400 fallbacks still work.
    res.status(groqRes.status).setHeader('Content-Type', 'application/json');
    return res.send(text);
  } catch (error) {
    console.error('Chat proxy error:', error instanceof Error ? error.message : error);
    return res.status(502).json({ error: 'AI service unreachable' });
  }
}

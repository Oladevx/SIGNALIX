import { NextRequest, NextResponse } from 'next/server';
import { createRouteHandlerClient } from '@supabase/auth-helpers-nextjs';
import { cookies } from 'next/headers';

// ─── POST /api/signals/analyze ──────────────────────────────────────────────
// Accepts { candles, instrument, timeframe }
// Queries Claude-3-5-Sonnet to perform professional AI market analysis
// ─────────────────────────────────────────────────────────────────────────────

// Simple in-memory rate limiting map: userId -> timestamps[]
const rateLimits = new Map<string, number[]>();

function isRateLimited(userId: string): boolean {
  const now = Date.now();
  const windowStart = now - 60000; // 60 seconds rolling window
  
  // Get existing timestamps for user
  const timestamps = rateLimits.get(userId) || [];
  
  // Filter out timestamps older than 60 seconds
  const currentTimestamps = timestamps.filter(t => t > windowStart);
  
  if (currentTimestamps.length >= 2) {
    return true;
  }
  
  // Add new timestamp and save
  currentTimestamps.push(now);
  rateLimits.set(userId, currentTimestamps);
  return false;
}

export async function POST(request: NextRequest) {
  try {
    const supabase = createRouteHandlerClient({ cookies });

    // 1. Auth check
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session) {
      return NextResponse.json(
        { error: 'Unauthorized. Please sign in to run AI analysis.' },
        { status: 401 }
      );
    }

    // Rate limiting check
    if (isRateLimited(session.user.id)) {
      return NextResponse.json(
        { error: 'Rate limit exceeded. Maximum 2 requests per minute.' },
        { status: 429 }
      );
    }

    // 2. Parse request body
    const body = await request.json();
    const { candles, instrument, timeframe } = body;

    if (!instrument || !timeframe || !Array.isArray(candles) || candles.length === 0) {
      return NextResponse.json(
        { error: 'Invalid request body. Expected { candles, instrument, timeframe }' },
        { status: 400 }
      );
    }

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey || apiKey === 'your_claude_key') {
      return NextResponse.json(
        { error: 'Claude API key is not configured in server environment (.env.local).' },
        { status: 500 }
      );
    }

    // 3. Slice latest candles to optimize context window & tokens (keep latest 35 bars)
    const recentCandles = candles.slice(-35);

    // 4. Construct Anthropic payload
    const systemPrompt = 
      "You are an elite institutional market analyst.\n" +
      "Analyze structural and liquidity patterns. You MUST NEVER output explicit BUY or SELL trade recommendations.\n" +
      "Respond ONLY in JSON — no markdown, no explanation.";

    const userContent = 
      `Analyze the latest price action for asset ${instrument} on timeframe ${timeframe}.\n` +
      `Here are the latest candles (ordered oldest to newest):\n` +
      `${JSON.stringify(recentCandles)}\n\n` +
      `Generate a JSON structure following these exact keys and type definitions:\n` +
      `{\n` +
      `  "marketCondition": "string (exactly 1 sentence overall condition summary)",\n` +
      `  "structureAnalysis": "string (exactly 1-2 sentences detailing market structure BOS/CHOCH details)",\n` +
      `  "liquidityAnalysis": "string (exactly 1-2 sentences detailing liquidity sweeps and FVG status)",\n` +
      `  "volatilityAnalysis": "string (exactly 1-2 sentences detailing volatility state, e.g. squeeze or expansion)",\n` +
      `  "confluenceAnalysis": "string (exactly 1-2 sentences detailing indicators and timeframes confluence)",\n` +
      `  "riskAssessment": {\n` +
      `     "currentMarket": "Bullish" | "Bearish" | "Ranging",\n` +
      `     "confluence": number (value 0 to 100 representing strength),\n` +
      `     "grade": "A+" | "A" | "B" | "C" | "D" | "REJECTED",\n` +
      `     "risk": "Low" | "Medium" | "High" | "Extreme",\n` +
      `     "reasons": string[] (array of factors/reasons, each prefixed with ✓ for positive or ✗ for negative risk factors)\n` +
      `  },\n` +
      `  "keyLevels": [\n` +
      `     { "price": number, "type": "support" | "resistance" | "pivot", "strength": 1 | 2 | 3 }\n` +
      `  ]\n` +
      `}`;

    // 5. Send POST to Anthropic Messages endpoint
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: 'claude-3-5-sonnet-20241022', // Standard Claude Sonnet model alias
        max_tokens: 1200,
        system: systemPrompt,
        messages: [
          { role: 'user', content: userContent }
        ],
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('[AI Analyze API] Claude response failure:', errorText);
      return NextResponse.json(
        { error: 'Failed to communicate with Claude API upstream.', details: errorText },
        { status: 502 }
      );
    }

    const responseData = await response.json();
    let textResult = responseData.content?.[0]?.text || '';

    // Clean any accidental markdown codeblock wrappers
    if (textResult.startsWith('```json')) {
      textResult = textResult.substring(7);
    } else if (textResult.startsWith('```')) {
      textResult = textResult.substring(3);
    }

    if (textResult.endsWith('```')) {
      textResult = textResult.substring(0, textResult.length - 3);
    }

    textResult = textResult.trim();

    // Parse verified JSON
    try {
      const parsedAnalysis = JSON.parse(textResult);
      return NextResponse.json(parsedAnalysis);
    } catch (parseErr) {
      console.error('[AI Analyze API] JSON parse failure. Raw payload:', textResult);
      return NextResponse.json(
        { error: 'AI returned invalid JSON syntax.', rawText: textResult },
        { status: 500 }
      );
    }

  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    console.error('[AI Analyze API] Unhandled error:', err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

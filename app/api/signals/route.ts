import { NextRequest, NextResponse } from 'next/server';
import { createRouteHandlerClient } from '@supabase/auth-helpers-nextjs';
import { cookies } from 'next/headers';
import { executeSignalEngine } from '@/lib/strategies';
import type { Candle } from '@/lib/strategies';

// ─── POST /api/signals ──────────────────────────────────────────────────────
// Runs the signal engine on submitted candle data and persists any generated
// signals to the Supabase `signals` table, tagged with the authenticated user.

export async function POST(request: NextRequest) {
  try {
    const supabase = createRouteHandlerClient({ cookies });

    // ── Auth check ──────────────────────────────────────────────────────
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session) {
      return NextResponse.json(
        { error: 'Unauthorized. Please sign in to generate signals.' },
        { status: 401 }
      );
    }

    // ── Parse body ──────────────────────────────────────────────────────
    const body = await request.json();
    const {
      instrument,
      timeframe,
      candles,
      multiTimeframeCandles,
    }: {
      instrument: string;
      timeframe: string;
      candles: Candle[];
      multiTimeframeCandles?: Record<string, Candle[]>;
    } = body;

    if (!instrument || !timeframe || !Array.isArray(candles) || candles.length === 0) {
      return NextResponse.json(
        {
          error:
            'Invalid request body. Expected { instrument: string, timeframe: string, candles: Candle[], multiTimeframeCandles?: Record<string, Candle[]> }',
        },
        { status: 400 }
      );
    }

    // ── Execute strategies & Log to Supabase ────────────────────────────
    const result = await executeSignalEngine(
      candles,
      instrument,
      timeframe,
      session.user.id,
      multiTimeframeCandles
    );

    return NextResponse.json({
      signals: result.signals,
      rejections: result.rejections,
      marketStructure: result.marketStructure,
      orderBlocks: result.orderBlocks,
      fvgs: result.fvgs,
      volatilityAnalysis: result.volatilityAnalysis,
      spikeAnalysis: result.spikeAnalysis,
      mtfConfluence: result.mtfConfluence,
      count: result.signals.length
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    console.error('[signals/POST] Unhandled error:', err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// ─── GET /api/signals ───────────────────────────────────────────────────────
// Returns recent signals for the authenticated user.
// Supports optional query params:
//   ?instrument=R_100   – filter by instrument
//   ?strategy=EMA       – filter by strategy name
//   ?limit=50           – max rows to return (default 50, max 200)

export async function GET(request: NextRequest) {
  try {
    const supabase = createRouteHandlerClient({ cookies });

    // ── Auth check ──────────────────────────────────────────────────────
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session) {
      return NextResponse.json(
        { error: 'Unauthorized. Please sign in to view signals.' },
        { status: 401 }
      );
    }

    // ── Query params ────────────────────────────────────────────────────
    const { searchParams } = new URL(request.url);
    const instrument = searchParams.get('instrument');
    const strategy = searchParams.get('strategy');
    const limitParam = searchParams.get('limit');
    const limit = Math.min(Math.max(parseInt(limitParam || '50', 10) || 50, 1), 200);

    // ── Build query ─────────────────────────────────────────────────────
    let query = supabase
      .from('signals')
      .select('*')
      .eq('user_id', session.user.id)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (instrument) {
      query = query.eq('instrument', instrument);
    }

    if (strategy) {
      query = query.eq('strategy', strategy);
    }

    const { data, error } = await query;

    if (error) {
      console.error('[signals/GET] Supabase query error:', error);
      return NextResponse.json(
        { error: 'Failed to fetch signals.', details: error.message },
        { status: 500 }
      );
    }

    return NextResponse.json({ signals: data, count: data?.length ?? 0 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    console.error('[signals/GET] Unhandled error:', err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

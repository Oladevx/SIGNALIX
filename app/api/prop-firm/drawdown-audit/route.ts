import { NextRequest, NextResponse } from 'next/server';
import { createRouteHandlerClient } from '@supabase/auth-helpers-nextjs';
import { cookies } from 'next/headers';

export async function POST(request: NextRequest) {
  try {
    const supabase = createRouteHandlerClient({ cookies });
    const { data: { session } } = await supabase.auth.getSession();

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const { currentBalance, startingBalance, todaysStartingBalance, equity } = body;

    if (
      currentBalance === undefined ||
      startingBalance === undefined ||
      todaysStartingBalance === undefined ||
      equity === undefined
    ) {
      return NextResponse.json({
        error: 'Invalid parameters. Required: { currentBalance, startingBalance, todaysStartingBalance, equity }'
      }, { status: 400 });
    }

    // Retrieve user's prop firm drawdown limit configurations
    const { data: config } = await supabase
      .from('white_label_configs')
      .select('daily_drawdown_limit, max_drawdown_limit')
      .eq('user_id', session.user.id)
      .maybeSingle();

    const dailyLimitPct = parseFloat(config?.daily_drawdown_limit as any || 5.0);
    const maxLimitPct = parseFloat(config?.max_drawdown_limit as any || 10.0);

    const dailyLimitDollars = todaysStartingBalance * (dailyLimitPct / 100);
    const maxLimitDollars = startingBalance * (maxLimitPct / 100);

    const currentDailyLoss = todaysStartingBalance - equity;
    const currentMaxDrawdown = startingBalance - equity;

    const dailyViolation = currentDailyLoss >= dailyLimitDollars;
    const maxViolation = currentMaxDrawdown >= maxLimitDollars;

    const isViolated = dailyViolation || maxViolation;
    const reasons: string[] = [];

    if (dailyViolation) {
      reasons.push(`Daily loss limit of ${dailyLimitPct}% reached (Loss: $${currentDailyLoss.toFixed(2)} / Limit: $${dailyLimitDollars.toFixed(2)})`);
    }
    if (maxViolation) {
      reasons.push(`Max drawdown limit of ${maxLimitPct}% reached (Drawdown: $${currentMaxDrawdown.toFixed(2)} / Limit: $${maxLimitDollars.toFixed(2)})`);
    }

    return NextResponse.json({
      success: true,
      complianceStatus: isViolated ? 'VIOLATED' : 'PASSED',
      limits: {
        dailyLimitPct,
        maxLimitPct,
        dailyLimitDollars,
        maxLimitDollars,
      },
      currentMetrics: {
        dailyLoss: currentDailyLoss,
        maxDrawdown: currentMaxDrawdown,
      },
      violations: reasons,
      timestamp: new Date().toISOString()
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Internal server error' }, { status: 500 });
  }
}

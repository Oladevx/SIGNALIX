import { NextResponse } from 'next/server';

/**
 * HTTP fallback for the Deriv WebSocket proxy endpoint.
 * The actual WebSocket upgrade is handled by the custom server (server.js).
 * This route responds to plain HTTP requests hitting /api/deriv-proxy.
 */

export async function GET() {
  return NextResponse.json({
    status: 'ok',
    message: 'Deriv WebSocket proxy is running. Connect via WebSocket upgrade.',
  });
}

export async function POST() {
  return NextResponse.json(
    { error: 'Method not allowed. Use GET or connect via WebSocket upgrade.' },
    { status: 405 }
  );
}

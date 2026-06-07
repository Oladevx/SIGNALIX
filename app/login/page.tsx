"use client";

import { useState, FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase";

export default function LoginPage() {
  const router = useRouter();
  const supabase = createClient();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isRegistering, setIsRegistering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      if (isRegistering) {
        const { data, error: authError } = await supabase.auth.signUp({
          email,
          password,
        });

        if (authError) {
          setError(authError.message);
          setLoading(false);
          return;
        }

        if (data?.user) {
          const { error: profileError } = await supabase.from('profiles').insert({
            user_id: data.user.id,
          });
          if (profileError) {
            console.error('Failed to create profile:', profileError.message);
          }
        }

        if (data?.session) {
          router.push("/dashboard");
        } else {
          setError("Registration successful! Check email for verification link, or log in.");
          setIsRegistering(false);
          setLoading(false);
        }
      } else {
        const { error: authError } = await supabase.auth.signInWithPassword({
          email,
          password,
        });

        if (authError) {
          setError(authError.message);
          setLoading(false);
          return;
        }

        router.push("/dashboard");
      }
    } catch {
      setError("An unexpected error occurred. Please try again.");
      setLoading(false);
    }
  };

  return (
    <>
      <style jsx>{`
        .scanline {
          position: fixed;
          top: 0;
          left: 0;
          width: 100%;
          height: 4px;
          background: linear-gradient(
            180deg,
            transparent 0%,
            rgba(0, 229, 255, 0.08) 50%,
            transparent 100%
          );
          box-shadow: 0 0 20px 4px rgba(0, 229, 255, 0.04);
          animation: scanline 8s linear infinite;
          pointer-events: none;
          z-index: 50;
        }

        .grid-bg {
          position: fixed;
          inset: 0;
          background-image: repeating-linear-gradient(
              0deg,
              transparent,
              transparent 59px,
              #0a1a24 59px,
              #0a1a24 60px
            ),
            repeating-linear-gradient(
              90deg,
              transparent,
              transparent 59px,
              #0a1a24 59px,
              #0a1a24 60px
            );
          opacity: 0.4;
          pointer-events: none;
          z-index: 0;
        }

        .status-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background-color: #00c87a;
          animation: pulse-glow 2s ease-in-out infinite;
          flex-shrink: 0;
        }

        .glass-card {
          background: rgba(10, 26, 36, 0.6);
          backdrop-filter: blur(20px);
          -webkit-backdrop-filter: blur(20px);
          border: 1px solid rgba(0, 229, 255, 0.15);
          border-radius: 4px;
          box-shadow: 0 0 60px rgba(0, 229, 255, 0.05);
        }

        .input-field {
          font-family: "SF Mono", "Fira Code", "Fira Mono", "Roboto Mono",
            monospace;
          background: transparent;
          border: none;
          border-bottom: 1px solid rgba(0, 229, 255, 0.3);
          color: #ffffff;
          width: 100%;
          padding: 12px 0;
          font-size: 15px;
          outline: none;
          transition: border-color 0.3s ease;
        }

        .input-field::placeholder {
          color: rgba(255, 255, 255, 0.25);
        }

        .input-field:focus {
          border-bottom-color: #00e5ff;
        }

        .auth-button {
          width: 100%;
          padding: 14px 24px;
          background: #00e5ff;
          color: #040c14;
          font-family: "Rajdhani", sans-serif;
          font-weight: 700;
          font-size: 15px;
          letter-spacing: 0.15em;
          text-transform: uppercase;
          border: none;
          border-radius: 2px;
          cursor: pointer;
          transition: all 0.25s ease;
          position: relative;
          overflow: hidden;
        }

        .auth-button:hover:not(:disabled) {
          box-shadow: 0 0 30px rgba(0, 229, 255, 0.35),
            0 0 60px rgba(0, 229, 255, 0.15);
          transform: scale(1.015);
        }

        .auth-button:active:not(:disabled) {
          transform: scale(0.99);
        }

        .auth-button:disabled {
          opacity: 0.7;
          cursor: not-allowed;
        }

        .auth-button--loading {
          animation: pulse-text 1.5s ease-in-out infinite;
        }

        .input-label {
          font-size: 11px;
          text-transform: uppercase;
          letter-spacing: 0.2em;
          color: rgba(0, 229, 255, 0.5);
          margin-bottom: 4px;
          display: block;
          font-family: "Rajdhani", sans-serif;
          font-weight: 500;
        }
      `}</style>

      <div
        className="font-display relative min-h-screen flex items-center justify-center"
        style={{ backgroundColor: "#040c14" }}
      >
        <title>{`Thorix Alpha // ${isRegistering ? "CREATE OPERATOR" : "SECURE ENTRANCE"}`}</title>

        {/* Animated grid background */}
        <div className="grid-bg" />

        {/* Scanline effect */}
        <div className="scanline" />

        {/* Login card */}
        <div
          className="glass-card relative z-10 w-full"
          style={{ maxWidth: 440, padding: 48 }}
        >
          {/* Header */}
          <div className="mb-10">
            <div className="flex items-center gap-3 mb-1">
              <h1
                className="text-3xl font-bold tracking-wide"
                style={{ color: "#ffffff", letterSpacing: "0.08em" }}
              >
                THORIX ALPHA
              </h1>
              <div className="status-dot" />
            </div>
            <p
              className="text-sm font-medium"
              style={{
                color: "#00E5FF",
                letterSpacing: "0.12em",
                fontFamily: "var(--font-mono)",
              }}
            >
              {isRegistering ? "// INIT OPERATOR" : "// SECURE PLATFORM INTERFACE"}
            </p>
          </div>

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Email */}
            <div>
              <label className="input-label" htmlFor="email">
                Email Address
              </label>
              <input
                id="email"
                type="email"
                className="input-field"
                placeholder="operator@thorixalpha.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                disabled={loading}
                autoComplete="email"
              />
            </div>

            {/* Password */}
            <div>
              <label className="input-label" htmlFor="password">
                Password
              </label>
              <input
                id="password"
                type="password"
                className="input-field"
                placeholder="••••••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                disabled={loading}
                autoComplete="current-password"
              />
            </div>

            {/* Error/Success message */}
            {error && (
              <div
                className="text-sm font-medium py-2"
                style={{
                  color: error.includes("successful") ? "#00c87a" : "#ff3d5a",
                  fontFamily: "var(--font-mono)",
                  fontSize: 13,
                }}
              >
                ⚠ {error}
              </div>
            )}

            {/* Submit button */}
            <div className="pt-2">
              <button
                type="submit"
                className={`auth-button ${loading ? "auth-button--loading" : ""}`}
                disabled={loading}
              >
                {isRegistering ? (loading ? "CREATING PROFILE..." : "CREATE PROFILE") : (loading ? "AUTHENTICATING..." : "AUTHENTICATE")}
              </button>
            </div>
          </form>

          {/* Mode Switcher */}
          <div className="mt-6 text-center">
            <button
              type="button"
              style={{ color: "#00E5FF", fontFamily: "var(--font-mono)", fontSize: "12px" }}
              className="text-sm hover:underline tracking-widest cursor-pointer focus:outline-none"
              onClick={() => {
                setError(null);
                setIsRegistering(!isRegistering);
              }}
            >
              {isRegistering ? "// ALREADY AN OPERATOR? LOGIN HERE" : "// NEW OPERATOR? REGISTER HERE"}
            </button>
          </div>

          {/* Footer */}
          <div className="mt-8 text-center">
            <p
              className="text-xs font-light"
              style={{
                color: "rgba(255, 255, 255, 0.15)",
                letterSpacing: "0.15em",
                fontFamily: "var(--font-mono)",
              }}
            >
              SECURE TRANSMISSION // AES-256
            </p>
          </div>
        </div>
      </div>
    </>
  );
}

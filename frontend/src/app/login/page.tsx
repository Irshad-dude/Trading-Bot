'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { getStoredToken, saveAuthSession, type AuthUser } from '@/lib/auth';

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (getStoredToken()) {
      router.replace('/');
    }
  }, [router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/backend/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.detail || data?.error || 'Invalid username or password.');
        setLoading(false);
        return;
      }
      if (data?.access_token && data?.user) {
        saveAuthSession(data.access_token, data.user as AuthUser);
        router.replace('/');
      } else {
        setError('Unexpected response from server.');
      }
    } catch {
      setError('Unable to reach authentication server.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md flex flex-col gap-6">
        {/* Brand Header */}
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="w-11 h-11 rounded-xl bg-slate-900 text-white flex items-center justify-center font-bold text-sm tracking-wider shadow-sm">
            NX
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Nexus Trading · SMC System
          </h1>
          <p className="text-xs font-mono text-slate-500">
            Multi-User Algorithmic Trading Platform
          </p>
        </div>

        {/* Login Card */}
        <Card className="bg-white border-slate-200 rounded-2xl p-6 shadow-sm flex flex-col gap-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
            <div>
              <h2 className="text-base font-bold text-slate-900">Sign In</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Access your personal trading account &amp; live 5M SMC engine
              </p>
            </div>
            <Badge variant="outline" className="font-mono text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200">
              DB VERIFIED
            </Badge>
          </div>

          {error && (
            <div className="px-3.5 py-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-mono text-rose-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="username" className="text-xs font-semibold text-slate-700 font-mono">
                Username
              </label>
              <input
                id="username"
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. irshad_trader"
                className="h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="password" className="text-xs font-semibold text-slate-700 font-mono">
                Password
              </label>
              <input
                id="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-400"
              />
            </div>

            <Button
              type="submit"
              disabled={loading}
              className="h-10 w-full bg-slate-900 hover:bg-slate-800 text-white font-mono font-bold text-xs rounded-lg cursor-pointer mt-1"
            >
              {loading ? 'Verifying in Database...' : 'Sign In to Dashboard'}
            </Button>
          </form>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs font-mono text-slate-500">
            <span>New to Nexus Trading?</span>
            <Link href="/register" className="text-indigo-600 hover:text-indigo-700 font-bold">
              Create Account →
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}

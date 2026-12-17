"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { LayoutGrid } from "lucide-react";
import { getBrowserClient } from "@/lib/supabase/client";
import { Button, Field, inputCls } from "@/components/ui";
import { toLoginEmail } from "@/lib/usernames";

const DEMO = [
  ["Administrator", "admin"],
  ["Senior Manager", "manager"],
  ["Supervisor A", "supervisor.a"],
  ["Supervisor D", "supervisor.d"],
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const { error } = await getBrowserClient().auth.signInWithPassword({ email: toLoginEmail(email), password });
    setLoading(false);
    if (error) return setError(error.message === "Invalid login credentials" ? "Wrong username or password" : error.message);
    router.replace("/dashboard");
    router.refresh();
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-center gap-2 text-slate-900">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <LayoutGrid size={18} />
          </span>
          <span className="text-xl font-semibold">TeamFlow</span>
        </div>
        <form onSubmit={signIn} className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h1 className="text-lg font-semibold">Sign in</h1>
          <Field label="Username">
            <input className={inputCls} type="text" autoComplete="username" autoCapitalize="none" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Password">
            <input className={inputCls} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <Button variant="primary" className="w-full" disabled={loading}>
            {loading ? "Signing in..." : "Sign in"}
          </Button>
        </form>
        {process.env.NEXT_PUBLIC_SHOW_DEMO_LOGINS === "true" && (
          <div className="mt-4 rounded-xl border border-dashed border-slate-300 p-4 text-xs text-slate-500">
            <p className="mb-2 font-medium text-slate-600">Demo accounts (password: teamflow-demo)</p>
            <div className="flex flex-wrap gap-1.5">
              {DEMO.map(([label, mail]) => (
                <button
                  key={mail}
                  type="button"
                  className="rounded-md bg-white px-2 py-1 text-slate-700 shadow-sm ring-1 ring-slate-200 hover:bg-slate-50"
                  onClick={() => {
                    setEmail(mail);
                    setPassword("teamflow-demo");
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

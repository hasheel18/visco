import { useState } from "react";
import { useNavigate, useOutletContext } from "react-router";

import { errorMessage, login, verifyTotp } from "../../lib/auth-client.js";

export function meta() {
  return [
    { title: "Visco — Admin sign in" },
    { name: "robots", content: "noindex, nofollow" },
  ];
}

export default function AdminLogin() {
  const { csrfToken } = useOutletContext();
  const navigate = useNavigate();
  const [step, setStep] = useState("credentials");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challenge, setChallenge] = useState("");
  const [activeCsrf, setActiveCsrf] = useState(csrfToken);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleCredentials(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await login({
        email,
        password,
        csrfToken: activeCsrf,
      });
      if (!result.ok || !result.data?.challenge) {
        setError(errorMessage(result.data, "Sign in failed."));
        if (result.data?.csrfToken) {
          setActiveCsrf(result.data.csrfToken);
        }
        return;
      }
      setChallenge(result.data.challenge);
      setActiveCsrf(result.data.csrfToken);
      setPassword("");
      setStep("totp");
    } catch {
      setError("Unable to reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleTotp(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await verifyTotp({
        challenge,
        code,
        csrfToken: activeCsrf,
      });
      if (!result.ok) {
        setError(errorMessage(result.data, "TOTP verification failed."));
        if (result.data?.csrfToken) {
          setActiveCsrf(result.data.csrfToken);
        }
        return;
      }
      navigate("/admin", { replace: true });
    } catch {
      setError("Unable to reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mx-auto max-w-md space-y-6 rounded border border-slate-200 bg-white p-6">
      <h1 className="text-2xl font-semibold">Admin sign in</h1>
      {error && (
        <p
          role="alert"
          className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800"
        >
          {error}
        </p>
      )}
      {step === "credentials" ? (
        <form onSubmit={handleCredentials} className="space-y-4">
          <label className="block space-y-1 text-sm">
            <span>Email</span>
            <input
              type="email"
              name="email"
              autoComplete="username"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2"
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span>Password</span>
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
          >
            {busy ? "Checking…" : "Continue to TOTP"}
          </button>
        </form>
      ) : (
        <form onSubmit={handleTotp} className="space-y-4">
          <p className="text-sm text-slate-700">
            Enter the 6-digit code from your authenticator app.
          </p>
          <label className="block space-y-1 text-sm">
            <span>TOTP code</span>
            <input
              type="text"
              name="code"
              inputMode="numeric"
              pattern="\d{6}"
              autoComplete="one-time-code"
              required
              value={code}
              onChange={(event) => setCode(event.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
          >
            {busy ? "Verifying…" : "Sign in"}
          </button>
          <button
            type="button"
            onClick={() => {
              setStep("credentials");
              setError("");
              setCode("");
            }}
            className="text-sm underline"
          >
            Use a different account
          </button>
        </form>
      )}
    </section>
  );
}

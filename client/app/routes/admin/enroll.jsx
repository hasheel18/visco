import { useState } from "react";
import {
  Link,
  useNavigate,
  useOutletContext,
  useSearchParams,
} from "react-router";

import {
  errorMessage,
  startEnrollment,
  verifyEnrollment,
} from "../../lib/auth-client.js";

export function meta() {
  return [
    { title: "Visco — Admin TOTP enrollment" },
    { name: "robots", content: "noindex, nofollow" },
  ];
}

export default function AdminEnroll() {
  const { csrfToken } = useOutletContext();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [token, setToken] = useState(params.get("token") ?? "");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [enrollment, setEnrollment] = useState(null);
  const [code, setCode] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleStart(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await startEnrollment({
        token,
        email,
        password,
        csrfToken,
      });
      if (!result.ok || !result.data?.confirmChallenge) {
        setError(errorMessage(result.data, "Enrollment could not be started."));
        return;
      }
      setEnrollment(result.data);
      setPassword("");
    } catch {
      setError("Unable to reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await verifyEnrollment({
        confirmChallenge: enrollment.confirmChallenge,
        code,
        csrfToken: enrollment.csrfToken,
      });
      if (!result.ok) {
        setError(errorMessage(result.data, "TOTP verification failed."));
        return;
      }
      setDone(true);
      navigate("/admin/login", { replace: true });
    } catch {
      setError("Unable to reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mx-auto max-w-md space-y-6 rounded border border-slate-200 bg-white p-6">
      <h1 className="text-2xl font-semibold">Enroll TOTP</h1>
      {error && (
        <p
          role="alert"
          className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800"
        >
          {error}
        </p>
      )}
      {done ? (
        <p className="text-sm text-slate-700">
          TOTP enrollment complete.{" "}
          <Link to="/admin/login" className="underline">
            Sign in
          </Link>
        </p>
      ) : !enrollment ? (
        <form onSubmit={handleStart} className="space-y-4">
          <p className="text-sm text-slate-700">
            Use the single-use enrollment invitation provided by the
            administrator.
          </p>
          <label className="block space-y-1 text-sm">
            <span>Enrollment invitation</span>
            <input
              type="text"
              name="token"
              required
              value={token}
              onChange={(event) => setToken(event.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2"
            />
          </label>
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
            {busy ? "Preparing…" : "Start enrollment"}
          </button>
        </form>
      ) : (
        <form onSubmit={handleVerify} className="space-y-4">
          <p className="text-sm text-slate-700">
            Scan this QR code with your authenticator app, then enter the
            6-digit code.
          </p>
          <div
            aria-label="TOTP enrollment QR code"
            className="flex justify-center"
            // Server-generated SVG from our own enrollment endpoint.
            dangerouslySetInnerHTML={{ __html: enrollment.qrSvg }}
          />
          <details className="text-xs text-slate-600">
            <summary>Manual setup key</summary>
            <code className="break-all">{enrollment.otpauthUri}</code>
          </details>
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
            {busy ? "Verifying…" : "Complete enrollment"}
          </button>
        </form>
      )}
    </section>
  );
}

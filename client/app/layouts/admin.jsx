import { Link, Navigate, Outlet, useLocation, useNavigate } from "react-router";

import { getSession, logout } from "../lib/auth-client.js";

export function meta() {
  return [
    { title: "Visco — Administration" },
    { name: "robots", content: "noindex, nofollow" },
  ];
}

export async function clientLoader() {
  try {
    const result = await getSession();
    if (!result.ok) {
      return { authenticated: false, session: null, csrfToken: null };
    }
    return {
      authenticated: result.data?.authenticated === true,
      session: result.data?.session ?? null,
      csrfToken: result.data?.csrfToken ?? null,
    };
  } catch {
    return { authenticated: false, session: null, csrfToken: null };
  }
}

clientLoader.hydrate = true;

export function HydrateFallback() {
  return (
    <main
      id="admin-content"
      className="mx-auto max-w-5xl px-6 py-10 text-slate-600"
    >
      <p>Loading administration session…</p>
    </main>
  );
}

export default function AdminLayout({ loaderData }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { authenticated, session, csrfToken } = loaderData ?? {
    authenticated: false,
    session: null,
    csrfToken: null,
  };
  const pathname = location.pathname.replace(/\/+$/, "") || "/";
  const isLogin = pathname === "/admin/login";
  const isEnroll = pathname === "/admin/enroll";

  if (!authenticated && !isLogin && !isEnroll) {
    return <Navigate to="/admin/login" replace />;
  }
  if (authenticated && isLogin) {
    return <Navigate to="/admin" replace />;
  }

  async function handleLogout() {
    await logout({ csrfToken });
    navigate("/admin/login", { replace: true });
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-300 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-6 py-4">
          <p className="text-sm font-semibold">Visco — administration</p>
          <nav
            aria-label="Administration"
            className="flex items-center gap-4 text-sm"
          >
            {authenticated && (
              <>
                <Link to="/admin" className="underline">
                  Dashboard
                </Link>
                <Link to="/admin/categories" className="underline">
                  Categories
                </Link>
                <Link to="/admin/equipment" className="underline">
                  Equipment
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="rounded border border-slate-300 px-3 py-1 hover:bg-slate-100"
                >
                  Sign out
                </button>
              </>
            )}
            <Link to="/" className="underline">
              Public site
            </Link>
          </nav>
        </div>
      </header>
      <main id="admin-content" className="mx-auto max-w-5xl px-6 py-10">
        <Outlet context={{ authenticated, session, csrfToken }} />
      </main>
    </div>
  );
}

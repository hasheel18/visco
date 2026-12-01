import { Link, Outlet } from "react-router";

export default function AdminLayout() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-300 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-6 py-4">
          <p className="text-sm font-semibold">Visco — administration</p>
          <nav aria-label="Foundation verification" className="text-sm">
            <Link to="/" className="underline">
              Back to public verification
            </Link>
          </nav>
        </div>
      </header>
      <main id="admin-content" className="mx-auto max-w-5xl px-6 py-10">
        <p className="mb-6 rounded border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Unauthenticated development placeholder. No authentication,
          authorization or dashboard features are implemented. Do not deploy
          or expose publicly.
        </p>
        <Outlet />
      </main>
    </div>
  );
}

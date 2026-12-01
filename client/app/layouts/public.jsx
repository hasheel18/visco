import { Link, Outlet } from "react-router";

export default function PublicLayout() {
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <a
        href="#public-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:rounded focus:bg-slate-900 focus:px-3 focus:py-2 focus:text-white"
      >
        Skip to content
      </a>
      <header className="border-b border-slate-200">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-6 py-4">
          <Link to="/" className="text-lg font-semibold">
            Visco
          </Link>
          <nav aria-label="Foundation verification" className="text-sm">
            <ul className="flex gap-4">
              <li>
                <Link to="/" className="underline">
                  Public verification
                </Link>
              </li>
              <li>
                <Link to="/admin" className="underline">
                  Admin verification
                </Link>
              </li>
            </ul>
          </nav>
        </div>
      </header>
      <main id="public-content" className="mx-auto max-w-5xl px-6 py-10">
        <Outlet />
      </main>
      <footer className="border-t border-slate-200">
        <p className="mx-auto max-w-5xl px-6 py-6 text-sm text-slate-600">
          Foundation verification only — no business information.
        </p>
      </footer>
    </div>
  );
}

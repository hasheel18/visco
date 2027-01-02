import { Link, useOutletContext } from "react-router";

export function meta() {
  return [
    { title: "Visco — Admin dashboard" },
    { name: "robots", content: "noindex, nofollow" },
  ];
}

export default function Dashboard() {
  const { session } = useOutletContext();

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Admin dashboard</h1>
      <p className="text-sm text-slate-700">
        Signed in with a verified TOTP session. Server-side session state is
        active.
      </p>
      <dl className="grid gap-2 rounded border border-slate-200 bg-white p-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="font-medium text-slate-600">Administrator ID</dt>
          <dd>{session?.adminId ?? "—"}</dd>
        </div>
        <div>
          <dt className="font-medium text-slate-600">Session expires</dt>
          <dd>
            {session?.expiresAt
              ? new Date(session.expiresAt).toLocaleString()
              : "—"}
          </dd>
        </div>
      </dl>
      <p className="text-sm text-slate-600">
        Manage your catalogue:{" "}
        <Link to="/admin/categories" className="underline">
          Categories
        </Link>{" "}
        and{" "}
        <Link to="/admin/equipment" className="underline">
          Equipment
        </Link>
        . Inventory management is planned for an upcoming milestone.{" "}
        <Link to="/" className="underline">
          View public site
        </Link>
      </p>
    </section>
  );
}

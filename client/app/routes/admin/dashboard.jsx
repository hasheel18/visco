import { Link } from "react-router";

export function meta() {
  return [
    { title: "Visco — Admin foundation verification" },
    { name: "robots", content: "noindex, nofollow" },
  ];
}

export async function clientLoader() {
  return {
    status: "ADMIN_CLIENT_VERIFICATION_READY",
    source: "synthetic",
  };
}

clientLoader.hydrate = true;

export function HydrateFallback() {
  return (
    <section aria-live="polite" className="text-slate-600">
      <p>ADMIN_FALLBACK_VERIFICATION</p>
    </section>
  );
}

export default function Dashboard({ loaderData }) {
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Admin foundation verification</h1>
      <p className="text-slate-700">{loaderData.status}</p>
      <p className="text-sm text-slate-600">
        Client-rendered verification data ({loaderData.source}). No API,
        database or stored credentials are accessed.
      </p>
      <p className="text-sm">
        <Link to="/" className="underline">
          Return to public verification
        </Link>
      </p>
    </section>
  );
}

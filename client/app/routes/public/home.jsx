import { Link } from "react-router";

export function meta() {
  return [{ title: "Visco — Public SSR verification" }];
}

export async function loader() {
  return {
    verification: "PUBLIC_SERVER_VERIFICATION_DATA",
    source: "synthetic",
  };
}

export default function Home({ loaderData }) {
  return (
    <section className="space-y-4">
      <h1 className="text-3xl font-semibold text-slate-900">
        Public SSR foundation verification
      </h1>
      <p className="text-slate-700">
        This page verifies server-side rendering of the public route.
      </p>
      <p className="text-sm text-slate-600">
        Server loader data: {loaderData.verification} ({loaderData.source}).
      </p>
      <p className="text-sm">
        <Link to="/admin" className="underline">
          Open admin verification placeholder
        </Link>
      </p>
    </section>
  );
}

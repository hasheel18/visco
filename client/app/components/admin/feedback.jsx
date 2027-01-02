export function StatusMessage({ tone = "error", children }) {
  if (!children) {
    return null;
  }
  const isError = tone === "error";
  return (
    <p
      role={isError ? "alert" : "status"}
      className={`rounded border p-3 text-sm ${
        isError
          ? "border-red-300 bg-red-50 text-red-800"
          : "border-emerald-300 bg-emerald-50 text-emerald-800"
      }`}
    >
      {children}
    </p>
  );
}

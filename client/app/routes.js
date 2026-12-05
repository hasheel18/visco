import { index, layout, prefix } from "@react-router/dev/routes";

export default [
  layout("./layouts/public.jsx", [index("./routes/public/home.jsx")]),
  ...prefix("admin", [
    layout("./layouts/admin.jsx", [
      index("./routes/admin/dashboard.jsx"),
    ]),
  ]),
];

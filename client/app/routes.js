import { index, layout, prefix, route } from "@react-router/dev/routes";

export default [
  layout("./layouts/public.jsx", [index("./routes/public/home.jsx")]),
  ...prefix("admin", [
    layout("./layouts/admin.jsx", [
      index("./routes/admin/dashboard.jsx"),
      route("login", "./routes/admin/login.jsx"),
      route("enroll", "./routes/admin/enroll.jsx"),
    ]),
  ]),
];

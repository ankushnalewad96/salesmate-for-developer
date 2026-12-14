/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  serverExternalPackages: ["@electric-sql/pglite", "postgres"],
  // Migrations are read from ./drizzle at runtime.
  outputFileTracingIncludes: { "/**": ["./drizzle/**/*"] },
};
export default nextConfig;

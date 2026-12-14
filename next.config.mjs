/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  // Report uploads go through a server action; Vercel caps request bodies at 4.5 MB.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  serverExternalPackages: ["@electric-sql/pglite", "postgres"],
  // Migrations are read from ./drizzle at runtime.
  outputFileTracingIncludes: { "/**": ["./drizzle/**/*"] },
};
export default nextConfig;

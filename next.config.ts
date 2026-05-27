import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      {
        source: "/admin/funcionarios",
        destination: "/admin/colaboradores",
        permanent: true,
      },
      {
        source: "/admin/funcionarios/:path*",
        destination: "/admin/colaboradores/:path*",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;

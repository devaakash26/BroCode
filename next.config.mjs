/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    remotePatterns: [
      { hostname: "res.cloudinary.com" },
      { hostname: "lh3.googleusercontent.com" },
      { hostname: "encrypted-tbn0.gstatic.com" },
      { hostname: "avatars.githubusercontent.com" },
      { hostname: "ui-avatars.com" },
      { hostname: "secure.gravatar.com" },
      { hostname: "neetcode.vercel.app" },
      { hostname: "vercel.app" },
    ],
  },

  experimental: {
    // Keep the pre-14.1 behaviour for useSearchParams() without <Suspense> (the
    // sidebar, sign-in form and a few pages). Next 15 drops this flag: wrap them first.
    missingSuspenseWithCSRBailout: false,
    // Don't list packages that client components import statically (e.g.
    // framer-motion): since Next 14.2 those components become undefined on the server.
    serverComponentsExternalPackages: [
      "socket.io-client",
      "monaco-editor",
    ],
  },

  webpack: (config, { isServer }) => {
    if (isServer) {
      config.externals = [...config.externals, "socket.io-client"];
    }
    return config;
  },

  async rewrites() {
    return [
      {
        source: "/socket.io/:path*",
        destination: "/api/socket.io/:path*",
      },
      {
        source: "/socket-health",
        destination: "/api/socket-health",
      },
    ];
  },

  poweredByHeader: false,
  reactStrictMode: true,
  swcMinify: true,
};

export default nextConfig;

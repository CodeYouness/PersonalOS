/** @type {import('next').NextConfig} */
const nextConfig = {
  // Next writes upgrade instructions for agents into AGENTS.md by default.
  // Off: a dependency is upgraded when it is asked for, on its own branch.
  experimental: { agentUpgrade: false },
};

export default nextConfig;

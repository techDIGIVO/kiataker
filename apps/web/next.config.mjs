/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@kiataker/tokens", "@kiataker/copy", "@kiataker/contracts"],
  env: {
    API_BASE_URL: process.env.API_BASE_URL ?? "http://localhost:4000",
    // "true" sends the site's "Chat with Kiataker" buttons to WhatsApp. Unset = they open the
    // website chat (the same agent), for use until the number is live on the Meta Cloud API.
    CHAT_OPENS_WHATSAPP: process.env.CHAT_OPENS_WHATSAPP ?? "false",
  },
};

export default nextConfig;

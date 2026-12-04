import type { Core } from "@strapi/strapi";

const config: Core.Config.Middlewares = [
  "strapi::logger",
  "strapi::errors",
  {
    name: "strapi::security",
    config: {
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          "connect-src": ["'self'", "https:"],
          "img-src": ["'self'", "data:", "blob:", "res.cloudinary.com"],
          "media-src": ["'self'", "data:", "blob:", "res.cloudinary.com"],
          upgradeInsecureRequests: null,
        },
      },
    },
  },
  {
    name: "strapi::cors",
    config: {
      headers: ["Content-Type", "Authorization", "Accept", "Origin"],
      origin: [
        "https://caaf-2.vercel.app",
        "https://staging.capitalasaforce.com",
        "https://capitalasaforce.com",
        "https://www.capitalasaforce.com",
        "http://localhost:3000",
        "http://localhost:1337",
      ],
    },
  },
  "global::rate-limit",
  "strapi::poweredBy",
  "strapi::query",
  // includeUnparsed keeps the raw body for the Stripe webhook signature check.
  { name: "strapi::body", config: { includeUnparsed: true } },
  "strapi::session",
  "strapi::favicon",
  "strapi::public",
];

export default config;

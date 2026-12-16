// src/app.js
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { env } from "./config/env.js";
import { errorHandler, notFound } from "./middleware/errorHandler.js";
import { apiLimiter, originCheck, proxyGate } from "./middleware/security.js";
import routes from "./routes/index.js";

export function createApp() {
  const app = express();

  app.set("trust proxy", env.trustProxy);
  app.disable("x-powered-by");

  app.use(helmet());
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || env.corsOrigins.includes(origin)),
      credentials: true,
    })
  );
  // Reports carry long texts; everything else keeps the small limit
  app.use("/api/reports", express.json({ limit: "2mb" }));
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());
  app.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  app.use("/api", proxyGate, apiLimiter, originCheck, routes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

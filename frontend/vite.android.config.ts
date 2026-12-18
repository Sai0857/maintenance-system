import { readFileSync } from "node:fs";
import { defineConfig, mergeConfig } from "vite";
import baseConfig from "./vite.config";

const { ECMMS_WIFI_HOST: host, ECMMS_WIFI_PHONE: phone, ECMMS_WIFI_CERT: cert, ECMMS_WIFI_KEY: key } = process.env;
if (!host || !phone || !cert || !key) {
  throw new Error("Set the ECMMS Wi-Fi host, phone address, TLS certificate, and TLS key.");
}

export default defineConfig(mergeConfig(baseConfig, {
  plugins: [{
    name: "android-wifi-phone-access",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.socket.remoteAddress === phone || request.socket.remoteAddress === host) {
          next();
        } else {
          response.writeHead(403).end("This test server is limited to the configured Android phone.");
        }
      });
    },
  }],
  server: {
    host,
    port: 5443,
    strictPort: true,
    hmr: false,
    https: { cert: readFileSync(cert), key: readFileSync(key) },
  },
}));

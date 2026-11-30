import { defineConfig } from "vite";

// Verbind alvast met de MEP-API (scheelt een ronde bij het eerste verzoek).
export default defineConfig({
  plugins: [
    {
      name: "preconnect-mep",
      transformIndexHtml(html) {
        const api = process.env.VITE_MEP_API ?? "http://localhost:8787";
        let origin = "";
        try {
          origin = new URL(api).origin;
        } catch {
          return html;
        }
        return html.replace(
          "<title>",
          `<link rel="preconnect" href="${origin}" crossorigin />\n    <title>`,
        );
      },
    },
  ],
});

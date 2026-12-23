import { defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "zrg-site",
		domains: ["zrg.jp"],
		compatibilityDate: "2026-12-17",
		assets: {
			htmlHandling: "auto-trailing-slash",
			notFoundHandling: "404-page",
		},
	},
});

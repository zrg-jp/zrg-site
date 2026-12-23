import { defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "zrg-site",
		domains: ["zrg.jp"],
		compatibilityDate: "2026-12-17",
		// workers.dev の本番 URL は出さず、PR プレビュー（cf previews deploy）用の
		// workers.dev URL だけを有効にする。previewUrls は未指定だと workersDev
		// （domains があるので false）に追従して無効になる。
		workersDev: false,
		previewUrls: true,
		assets: {
			htmlHandling: "auto-trailing-slash",
			notFoundHandling: "404-page",
		},
	},
});

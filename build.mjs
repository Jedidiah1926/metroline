/* src/를 묶어 파일 하나로 된 index.html을 만든다. --watch를 붙이면 고칠 때마다 다시 만들고 서버를 띄운다. */
import { readFile, writeFile } from "node:fs/promises";
import { context } from "esbuild";

const NOTE = "<!-- 자동으로 만든 파일입니다. src/를 고친 뒤 npm run build를 실행하세요. -->";

const page = {
  name: "page",
  setup(build) {
    build.onEnd(async ({ outputFiles, errors }) => {
      if (errors.length) return;
      const text = (ext) => outputFiles.find((f) => f.path.endsWith(ext)).text.trim();
      const html = await readFile("src/index.html", "utf8");
      const out = html
        .replace("<head>", () => "<head>" + NOTE)
        .replace("/*STYLE*/", () => text(".css"))
        .replace("/*SCRIPT*/", () => text(".js"));
      await writeFile("index.html", out);
      console.log(`index.html ${(Buffer.byteLength(out) / 1024).toFixed(1)}KB`);
    });
  },
};

const build = await context({
  entryPoints: { app: "src/main.ts", style: "src/style.css" },
  bundle: true,
  minify: true,
  write: false,
  outdir: "out",
  format: "iife",
  target: ["es2022", "chrome111", "safari16.4", "firefox113"],
  charset: "utf8",
  plugins: [page],
});

if (process.argv.includes("--watch")) {
  await build.watch();
  const { port } = await build.serve({ servedir: "." });
  console.log(`http://localhost:${port}`);
} else {
  await build.rebuild();
  await build.dispose();
}

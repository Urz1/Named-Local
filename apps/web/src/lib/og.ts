import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PRODUCT_NAME } from "@named-local/core";
import { colors } from "@named-local/ui";
import { Resvg } from "@resvg/resvg-js";
import satori from "satori";

const fontFile = (pkg: string, file: string) =>
  readFileSync(join(process.cwd(), "node_modules", "@fontsource", pkg, "files", file));

let fonts:
  | { name: string; data: Buffer; weight: 400 | 500 | 600 | 700; style: "normal" }[]
  | undefined;
function loadFonts() {
  fonts ??= [
    {
      name: "Archivo",
      data: fontFile("archivo", "archivo-latin-700-normal.woff"),
      weight: 700,
      style: "normal",
    },
    {
      name: "Inter",
      data: fontFile("inter", "inter-latin-500-normal.woff"),
      weight: 500,
      style: "normal",
    },
  ];
  return fonts;
}

type El = { type: string; props: { style?: Record<string, unknown>; children?: unknown } };
const el = (type: string, style: Record<string, unknown>, children?: unknown): El => ({
  type,
  props: { style, children },
});

/** 1200x630 PNG, drawn at build time from the design tokens. */
export async function renderOg(title: string, kicker: string): Promise<Uint8Array> {
  const size = title.length > 70 ? 56 : title.length > 45 ? 68 : 80;
  const tree = el(
    "div",
    {
      width: 1200,
      height: 630,
      display: "flex",
      flexDirection: "column",
      justifyContent: "space-between",
      padding: 72,
      boxSizing: "border-box",
      background: colors.sand100,
      borderLeft: `18px solid ${colors.teal800}`,
    },
    [
      el(
        "div",
        {
          display: "flex",
          alignItems: "center",
          gap: 16,
          fontFamily: "Inter",
          fontSize: 30,
          color: colors.teal800,
        },
        [
          el("div", { width: 18, height: 18, borderRadius: 9, background: colors.sun400 }),
          el("div", { display: "flex" }, `${PRODUCT_NAME} · ${kicker}`),
        ],
      ),
      el(
        "div",
        {
          display: "flex",
          fontFamily: "Archivo",
          fontWeight: 600,
          fontSize: size,
          lineHeight: 1.1,
          width: 980,
          color: colors.ink900,
        },
        title,
      ),
      el(
        "div",
        { display: "flex", fontFamily: "Inter", fontSize: 28, color: colors.ink600 },
        "AI visibility checks for US local service businesses",
      ),
    ],
  );
  const svg = await satori(tree as never, { width: 1200, height: 630, fonts: loadFonts() });
  return new Resvg(svg, { fitTo: { mode: "width", value: 1200 } }).render().asPng();
}

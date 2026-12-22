import { getCollection } from "astro:content";
import rss from "@astrojs/rss";
import { siteUrl } from "../config/site";
import { SITE_NAME } from "../lib/seo";

export async function GET() {
  const guides = (await getCollection("guides")).sort(
    (a, b) => b.data.updated.valueOf() - a.data.updated.valueOf(),
  );
  return rss({
    title: `${SITE_NAME} guides`,
    description: "Plain-language guides for pool service and repair owners.",
    site: siteUrl,
    items: guides.map((g) => ({
      title: g.data.title,
      description: g.data.description,
      pubDate: g.data.published,
      link: `/guides/${g.id}/`,
    })),
  });
}

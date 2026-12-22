import { getCollection } from "astro:content";
import type { APIRoute, GetStaticPaths } from "astro";
import { renderOg } from "../../lib/og";

export const getStaticPaths = (async () => {
  const guides = await getCollection("guides");
  return [
    {
      params: { slug: "home" },
      props: {
        title: "You do good work. AI does not know you exist.",
        kicker: "For pool companies",
      },
    },
    {
      params: { slug: "guides" },
      props: { title: "Guides for pool service owners", kicker: "Guides" },
    },
    { params: { slug: "about" }, props: { title: "About Named Local", kicker: "About" } },
    ...guides.map((g) => ({
      params: { slug: `guides/${g.id}` },
      props: { title: g.data.title, kicker: "Guide" },
    })),
  ];
}) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ props }) => {
  const png = await renderOg(props.title as string, props.kicker as string);
  return new Response(png as BodyInit, { headers: { "content-type": "image/png" } });
};

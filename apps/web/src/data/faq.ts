import { owner } from "../config/site";

/** Verbatim from the prototype home page. Also feeds the FAQPage JSON-LD, so it must match what is visible. */
export const FAQ: { q: string; a: string }[] = [
  {
    q: "Can you guarantee I will be named by ChatGPT?",
    a: "No. I guarantee the work, not the AI. If the free check shows nothing to fix, you pay nothing. If I do not deliver the Fix as described, including the day 14 and day 30 re-checks, I refund in full. If you are not happy with the quality of the work within 14 days of the Fix report, I refund in full, no questions asked. Nobody honest can guarantee an AI mention.",
  },
  {
    q: "I have been burned by marketing agencies before. Why is this different?",
    a: "It is not an agency. No monthly contract. One price, written down before you pay. You see the screenshots of who AI names before you decide. The work is the Google profile, listings, website text and reviews, things you can check yourself. No reports full of clicks and impressions.",
  },
  {
    q: "My customers still find me on Google Maps. Should I care about AI?",
    a: "Fair point. The Fix also cleans your Google profile, reviews and website, which helps Maps too. AI is a new lane, not a replacement. If your Maps traffic is strong and you do not want to add a lane, the free check will show you where you stand and you can stop there.",
  },
  {
    q: "Who am I dealing with, and where are you based?",
    a: "One person: Sadam Husen Ali, working from Addis Ababa, Ethiopia. I work with local businesses in the US by email, so time zones do not get in the way and I reply within 1 business day. There is no sales team and no call centre. You can write to me directly at any time.",
  },
  {
    q: "Is it safe to give you access to my Google profile and website?",
    a: "I ask for manager access only, never owner access, and only to the things the work needs. You send the invite yourself, so you can see exactly what I can touch, and you can remove me at any time. I never ask for your passwords. When the work ends I remove my access and your accounts stay yours.",
  },
  {
    q: "Will you change or post anything without asking me?",
    a: "No. You approve text before it goes live. I do not post as you, I do not contact your customers, and I do not write or buy reviews. For review requests I give you a ready-made message and you send it to your own customers.",
  },
  {
    q: "Is there a catch with the free check, and will you chase me?",
    a: "No catch. You get the screenshots with nothing to pay and no call required. If you decide not to go further, that is fine. I may follow up once to make sure the screenshots reached you; after that it is up to you, and if you ask me to stop I stop and delete your details.",
  },
  {
    q: "How much of my time does it take?",
    a: "About 10 minutes. You accept a Google Business Profile invite, give website access (or your web person's email), name 3 happy customers, and confirm facts only you know: prices, years in business, licence, payment methods, towns served. I do the rest.",
  },
  {
    q: "I only have a handful of customers. How do I get reviews?",
    a: "Start with your 3 happiest customers. I send a ready-made text. You send it yourself. Never pay for reviews. Google bans it and it can cost you the profile.",
  },
  {
    q: "What if the AI answers are all over the place?",
    a: 'They are. That is why the report shows the share: "named in 4 of 120 checks", not one answer. A single screenshot proves nothing. A repeated check does.',
  },
  {
    q: "Which businesses is this for?",
    a: "US local service businesses where one new customer is worth hundreds of dollars or more: plumbers, roofers, HVAC, pool service, dentists and similar. I tailor the questions, directories and competitors to your trade and city.",
  },
  {
    q: "How will you contact me, and what happens to my details?",
    a: `I answer by email from ${owner.email}, and send your screenshots there within 1 business day. I only phone you if you gave a number and it is useful, for example to agree a time to set up access. I do not add you to a mailing list and I do not sell your details. Reply "stop" at any time and I will stop and delete them.`,
  },
  {
    q: "How do I pay?",
    a: "I send you an invoice before the work starts. You pay it by US bank transfer (ACH) in US dollars, with the details on the invoice. Nothing is charged until you have the invoice and say yes. The free check needs no payment at all.",
  },
];

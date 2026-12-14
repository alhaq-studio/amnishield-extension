import { PACK_ADULT_DOMAINS, PACK_SOCIAL_DOMAINS } from "./packs.generated";

export const DEFAULT_HARMFUL_KEYWORDS = [
  "betting", "casino", "gambling", "poker", "roulette",
  "liquor", "vodka", "whiskey", "alcohol",
  "riba", "astrology", "horoscope", "pagan"
];

export const DEFAULT_GAMBLING_DOMAINS = [
  "bet365.com",
  "draftkings.com",
  "fanduel.com",
  "pokerstars.com",
  "888casino.com",
  "betway.com",
  "williamhill.com",
  "stake.com",
  "roobet.com",
  "bovada.lv",
  "betmgm.com"
];

export const DEFAULT_SOCIAL_DOMAINS = [
  "facebook.com",
  "instagram.com",
  "tiktok.com",
  "twitter.com",
  "x.com",
  "snapchat.com",
  "reddit.com",
  "threads.net",
  "tumblr.com",
  "pinterest.com"
];

export const DEFAULT_SOCIAL_DOMAIN_SET: Set<string> = new Set([
  ...DEFAULT_SOCIAL_DOMAINS,
  ...PACK_SOCIAL_DOMAINS,
]);

export const DEFAULT_DATING_DOMAINS = [
  "tinder.com",
  "bumble.com",
  "hinge.co",
  "okcupid.com",
  "match.com",
  "badoo.com",
  "plentyoffish.com",
  "pof.com",
  "eharmony.com",
  "grindr.com"
];

export const DEFAULT_ADULT_KEYWORDS = [
  "porn", "xxx", "erotic", "naked", "nude", "nudity", "lust", "lewd",
  "nsfw", "fetish", "escort", "hookup", "camgirl", "camguy", "sugarbaby", "sugardaddy",
  "anal", "oral", "bdsm", "bondage", "orgasm", "orgy", "sensual", "seductive", "provocative",
  "pornhub", "xvideos", "xhamster", "xnxx", "redtube", "youporn", "brazzers",
  "bangbros", "pornstar", "hentai", "ecchi", "jav", "masturbat",
  "spankbang", "onlyfans", "chaturbate", "cam4", "bongacams", "adultfriendfinder", "tiktokporn"
];

export const DEFAULT_ADULT_DOMAINS = [
  // Major Tube & Video Sites
  "pornhub.com",
  "xvideos.com",
  "xhamster.com",
  "xnxx.com",
  "redtube.com",
  "youporn.com",
  "brazzers.com",
  "bangbros.com",
  "spankbang.com",
  "porn.com",
  "sex.com",
  "tnaflix.com",
  "eporner.com",
  "tube8.com",
  "xvideos2.com",
  "beeg.com",
  "empflix.com",
  "faphouse.com",
  "heavy-r.com",
  "vixen.com",
  "blacked.com",
  "naughtyamerica.com",
  "realitykings.com",
  "mofos.com",
  "digitalplayground.com",
  "wicked.com",
  "txxx.com",
  "hclips.com",
  "upornia.com",
  "hdzog.com",
  "vjav.com",
  "xanimeporn.com",
  "javhd.com",
  "javmost.com",
  "r18.com",
  "dromaeo.com",

  // Cam & Live Show Networks
  "chaturbate.com",
  "cam4.com",
  "bongacams.com",
  "livejasmin.com",
  "stripchat.com",
  "myfreecams.com",
  "camster.com",
  "camsoda.com",
  "flirt4free.com",
  "streamate.com",
  "imlive.com",
  "jasmin.com",

  // Adult Creator & Subscription Platforms
  "onlyfans.com",
  "fansly.com",
  "manyvids.com",
  "loyalfans.com",
  "fanvue.com",
  "justfor.fans",
  "nudestars.com",
  "adultfriendfinder.com",

  // Hentai & Anime Adult Sites
  "hentaihaven.xxx",
  "nhentai.net",
  "gelbooru.com",
  "rule34.xxx",
  "rule34.paheal.net",
  "e-hentai.org",
  "exhentai.org",
  "hanime.tv",
  "hentaidude.com",
  "hentai2read.com",
  "tbib.org",
  "hitomi.la",
  "asmhentai.com",
  "pururin.to",

  // Adult Image & Gallery Sites
  "imagefap.com",
  "pornpics.com",
  "fapdu.com",
  "erome.com",
  "bazoocam.org"
];

export const DEFAULT_ADULT_DOMAIN_SET: Set<string> = new Set([
  ...DEFAULT_ADULT_DOMAINS,
  ...PACK_ADULT_DOMAINS,
]);

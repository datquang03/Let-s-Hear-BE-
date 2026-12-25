const aliases = {
  ko:"không", k:"không", khum:"không", hong:"không", hông:"không",
  dc:"được", đc:"được", j:"gì", z:"vậy", zậy:"vậy", v:"vậy",
  m:"mày", t:"tao", ny:"người yêu", cr:"crush", bùn:"buồn",
  iu:"yêu", gòi:"rồi", r:"rồi", bro:"bạn", ní:"bạn",
  may:"mày", mayy:"mày", ngu:"ngu", nguu:"ngu", nguuu:"ngu",
  ngáo:"ngáo", ngáo:"ngáo", khờ:"khờ", kho:"khờ"
};

export function stripDiacritics(value) {
  return value.normalize("NFD").replace(/\p{M}+/gu,"").replace(/đ/g,"d").replace(/Đ/g,"D");
}

export function normalizeRayText(value) {
  const original=typeof value==="string"?value:"";
  const unicode=original.normalize("NFKC").toLowerCase()
    .replace(/([^\s])\1{2,}/gu,(match,character)=>character.repeat(2));
  const tokens=unicode.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
    .map(token=>Object.hasOwn(aliases,token)?aliases[token]:token);
  const normalized=tokens.join(" ");
  return {
    original,
    normalized,
    search:stripDiacritics(normalized).replace(/\s+/g," ").trim(),
    emoji:[...original.matchAll(/[\p{Extended_Pictographic}]/gu)].map(match=>match[0]),
    negative:/\b(không|khum|ko|chẳng|chả|đừng|khỏi|no|not|never)\b/u.test(normalized)
  };
}

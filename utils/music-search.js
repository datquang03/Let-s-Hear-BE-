export const fold = s => s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replaceAll("đ","d")
  .replace(/[^\p{L}\p{N}]+/gu," ").trim();
const groups = ["aàáảãạăằắẳẵặâầấẩẫậ","eèéẻẽẹêềếểễệ","iìíỉĩị","oòóỏõọôồốổỗộơờớởỡợ",
  "uùúủũụưừứửữự","yỳýỷỹỵ","dđ"];
// Input has already been reduced to letters, numbers and spaces.
export function pattern(text) {
  return [...text].map(c => {
    const variants = groups.find(g => g[0] === c);
    return variants ? "[" + variants + "]" : c === " " ? "[^\\p{L}\\p{N}]{1,8}" : c;
  }).join("");
}

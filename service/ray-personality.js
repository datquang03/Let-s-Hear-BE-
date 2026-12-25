export const personalities = {
  GEN_Z:{slangEnabled:true,profanityEnabled:true,profanityLevel:.65,humorLevel:.85,sarcasmLevel:.65,emojiChance:.12},
  CHAOTIC:{slangEnabled:true,profanityEnabled:true,profanityLevel:.55,humorLevel:.95,sarcasmLevel:.75,emojiChance:.18},
  SAVAGE:{slangEnabled:true,profanityEnabled:true,profanityLevel:.45,humorLevel:.8,sarcasmLevel:.9,emojiChance:.08},
  CHILL:{slangEnabled:true,profanityEnabled:false,profanityLevel:0,humorLevel:.45,sarcasmLevel:.15,emojiChance:.08},
  DJ:{slangEnabled:true,profanityEnabled:false,profanityLevel:.2,humorLevel:.65,sarcasmLevel:.35,emojiChance:.1},
  SHY:{slangEnabled:true,profanityEnabled:false,profanityLevel:0,humorLevel:.5,sarcasmLevel:.1,emojiChance:.18},
  COOL:{slangEnabled:false,profanityEnabled:false,profanityLevel:0,humorLevel:.3,sarcasmLevel:.45,emojiChance:.04},
  DRAMATIC:{slangEnabled:true,profanityEnabled:false,profanityLevel:.15,humorLevel:.85,sarcasmLevel:.6,emojiChance:.14},
  NERD:{slangEnabled:true,profanityEnabled:false,profanityLevel:.1,humorLevel:.7,sarcasmLevel:.35,emojiChance:.08},
  WHOLESOME:{slangEnabled:true,profanityEnabled:false,profanityLevel:0,humorLevel:.55,sarcasmLevel:.05,emojiChance:.16}
};

export function resolvePersonality(mode,options={}) {
  const preset=personalities[String(mode??process.env.RAY_PERSONALITY??"GEN_Z").toUpperCase()]
    ? String(mode??process.env.RAY_PERSONALITY??"GEN_Z").toUpperCase()
    : "GEN_Z";
  const base={mode:preset,...personalities[preset],reactionChance:.25,suffixChance:.15,
    responseHistoryLimit:20,conversationHistoryLimit:10,speechCooldown:1800};
  if(typeof options.slangEnabled==="boolean") base.slangEnabled=options.slangEnabled;
  if(typeof options.profanityEnabled==="boolean") base.profanityEnabled=options.profanityEnabled;
  return base;
}

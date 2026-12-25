export const animationDurations={
  sing:10000,dance:8000,rap:10000,jump:1800,spin:2500,laugh:3200,wave:2500,
  blush:3500,dizzy:3000,heart:4000,sleep:8000,celebrate:4500,nod:2500,talk:3000,
  annoyed:2500,confused:3000,think:3000,wake:2500,proud:3500,error:3000
};

const legacyAnimation=new Set(["talk","wave","nod","celebrate"]);
export const intentPresentation={
  ask_sing:{emotion:"SINGING",animation:"sing",emotionLegacy:"HAPPY",animationLegacy:"celebrate",prop:"microphone"},
  ask_dance:{emotion:"DANCING",animation:"dance",emotionLegacy:"EXCITED",animationLegacy:"celebrate",prop:null},
  ask_rap:{emotion:"EXCITED",animation:"rap",emotionLegacy:"EXCITED",animationLegacy:"celebrate",prop:"microphone"},
  ask_jump:{emotion:"EXCITED",animation:"jump",emotionLegacy:"EXCITED",animationLegacy:"celebrate",prop:null},
  ask_spin:{emotion:"PLAYFUL",animation:"spin",emotionLegacy:"HAPPY",animationLegacy:"celebrate",prop:null},
  greeting:{emotion:"HAPPY",animation:"wave",emotionLegacy:"HAPPY",animationLegacy:"wave",prop:null},
  compliment:{emotion:"EMBARRASSED",animation:"blush",emotionLegacy:"HAPPY",animationLegacy:"wave",prop:null},
  flirting:{emotion:"EMBARRASSED",animation:"heart",emotionLegacy:"HAPPY",animationLegacy:"nod",prop:null},
  funny:{emotion:"LAUGHING",animation:"laugh",emotionLegacy:"HAPPY",animationLegacy:"celebrate",prop:null},
  insult:{emotion:"ANNOYED",animation:"annoyed",emotionLegacy:"ANNOYED",animationLegacy:"nod",prop:null},
  confused:{emotion:"CONFUSED",animation:"confused",emotionLegacy:"THINKING",animationLegacy:"nod",prop:null},
  spam:{emotion:"DIZZY",animation:"dizzy",emotionLegacy:"THINKING",animationLegacy:"nod",prop:null},
  sadness:{emotion:"CHILL",animation:"nod",emotionLegacy:"CHILL",animationLegacy:"nod",prop:null},
  sleep:{emotion:"SLEEPING",animation:"sleep",emotionLegacy:"SLEEPY",animationLegacy:"nod",prop:null},
  wake:{emotion:"SURPRISED",animation:"wake",emotionLegacy:"SURPRISED",animationLegacy:"wave",prop:null},
  celebrate:{emotion:"CELEBRATING",animation:"celebrate",emotionLegacy:"CELEBRATING",animationLegacy:"celebrate",prop:null},
  thinking:{emotion:"THINKING",animation:"think",emotionLegacy:"THINKING",animationLegacy:"nod",prop:null},
  music_recommend:{emotion:"MUSIC_REQUEST",animation:"nod",emotionLegacy:"VIBING",animationLegacy:"nod",prop:null},
  proud:{emotion:"PROUD",animation:"proud",emotionLegacy:"CELEBRATING",animationLegacy:"celebrate",prop:null},
  error:{emotion:"CONFUSED",animation:"error",emotionLegacy:"THINKING",animationLegacy:"nod",prop:null}
};

export function rayPresentation(intentOrData,emotionFallback="HAPPY",animationFallback="nod") {
  const direct=intentPresentation[intentOrData];
  if(direct) return direct;
  return {
    emotion:emotionFallback,
    animation:legacyAnimation.has(animationFallback)?animationFallback:"nod",
    emotionLegacy:emotionFallback,
    animationLegacy:legacyAnimation.has(animationFallback)?animationFallback:"nod",
    prop:null
  };
}

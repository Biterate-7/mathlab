import { slips } from "../spelling";
import { tidy, tokenise } from "../tokens";
import { isKnown, isQuiet, KNOWN_WORDS } from "./lexicon";

/**
 * The first stage. Puts the words into a plain, regular form without deciding
 * what they mean: contractions are spelled out, abbreviations and slips put
 * right, and the parts that are only manners taken off.
 */
export interface Normalised {
  text: string;
  /** Slips of the pen that have only one possible sense. */
  repairs: number;
  /** Words that had to be guessed from ones that look like them. */
  guesses: { from: string; to: string; /** A letter missed, doubled or swapped, as anyone does. Any other guess is checked before it is acted on. */ isPlain: boolean }[];
}

const SHORT: [RegExp, string][] = [
  [/\bhow much(?: (?:space|room|water|liquid|air|sand|stuff))? (it|this|that|they|(?:the|this|that|my) (?:cylinder|cone|sphere|ball|cuboid|cube|box|tube|solid|shape|figure|object)) (?:can|could|will|would|does|might)? ?(?:holds?|contains?|takes? up|fits?|occup(?:y|ies))\b/gi, "the volume of $1"],
  [/\b(multiply|open|work|write|expand|times|cancel) (it|this|that|them) all (out|up)\b/gi, "$1 $2 $3"], [/\bhow (?:big|large) is the (?:area|region|space|gap)\b/gi, "find the area"],
  [/^(?:go|run|step) (?:me )?through (.+?)(?:,? step by step|,? one step at a time)?$/gi, "show the steps for $1"],
  [/\bhow many (?:different |possible |distinct )?(pairs|threes|trios) (?:can|could|are|of|do).*?\b(?:from|out of|with|among) (\w+)\b.*$/gi, "how many ways are there to choose $1 from $2"], [/\bto choose pairs from\b/gi, "to choose 2 from"], [/\bto choose (?:threes|trios) from\b/gi, "to choose 3 from"],
  [/\bhow (?:big|large|wide) is the (?:cross[- ]section|slice|cut)\b/gi, "what is the area of the cross section"], [/\barea of the cut surface\b/gi, "area of the cross section"],
  [/\bhow much(?: (?:space|room|water|liquid|air|sand|stuff))? (?:does|can|could|will|would) (it|this|that|they|(?:the|this|that|my) (?:cylinder|cone|sphere|ball|cuboid|cube|box|tube|solid|shape|figure|object)) (?:hold|contain|take up|fit|occupy|fill)(?: inside| in it)?/gi, "what is the volume of $1"],
  [/\bhow much(?: (?:space|room|water|liquid|air|sand|stuff))? (?:is there |is |fits |would fit |can fit |goes )?(?:inside|in|into)(?: of)? (it|this|that|they|(?:the|this|that|my) (?:cylinder|cone|sphere|ball|cuboid|cube|box|tube|solid|shape|figure|object))(?=$|[?.!])/gi, "what is the volume of $1"],
  [/\bhow much (?:paint|paper|material|wrapping|wrapping paper|card|metal) (?:would|does|will|do|is) .*?\b(?:cover|wrap|paint|make|needed for|need for) (it|this|that|they|(?:the|this|that|my) (?:cylinder|cone|sphere|ball|cuboid|cube|box|tube|solid|shape|figure|object))(?=$|[?.!])/gi, "what is the surface area of $1"],
  [/\bd\^?2 ?y ?\/ ?d ?x\^?2\b|\bd squared y (?:by|over) d ?x squared\b|\bf ?''(?: ?\(x\))?(?! ?\()|\bf double (?:prime|dash)(?: of x\b)?/gi, "second derivative"],
  [/\bf ?' ?\((?!x\))([^)]+)\)|\bf (?:prime|dash) of (?!x\b)(\S+)/gi, "derivative at $1$2"], [/\bf ?'(?: ?\(x\)|(?![\w(]))|\bf (?:prime|dash)(?: of x\b)?/gi, "derivative"],
  [/^i (?:want|need|would like) (the .+?) back$/i, "show $1"], // "Let me see the roots" asks to be shown them. "Let me see if" asks something else.
  [/^(?:please )?(?:let me|i want to|i would like to|i'd like to|(?:can|could|may) i|let's) (?:see|look at|have a look at) (?!if\b|whether\b|how\b|why\b|what\b|where\b|when\b|that\b(?! ))/i, "show "],
  [/^(?:(the|my) )?((?:x |y )?(?:grid ?lines?|grid|ax[ei]s|labels|numbers)) (on|off)$/i, "turn $3 the $2"],
  // A choice of so many from so many, whatever is being chosen.
  [/^(?:how many|the number of|number of|find the number of) (?:different |possible |distinct )?(?:sets|groups|teams|committees|hands|selections|samples|bunches|pairs) of (\w+)\b.*? (?:from|out of|with|among) (?:a (?:group|set|class|team|pack|total) of )?(\w+)\b.*$/i, "how many ways to choose $1 from $2"],
  [/\b(?:two|2) derivatives of\b|\bderivative two times of\b/gi, "second derivative of"], [/\b(?:three|3) derivatives of\b/gi, "third derivative of"],
  [/\b(reflect|mirror|flip)(.*?) (?:in|across|over|about|along) (?:the line )?y ?= ?0(?![\d.])/i, "$1$2 in the x axis"], [/\b(reflect|mirror|flip)(.*?) (?:in|across|over|about|along) (?:the line )?x ?= ?0(?![\d.])/i, "$1$2 in the y axis"],
  [/^((?:can |make |let |have |get )?(?:the |this |that |my )?table) (?:to )?(?:go(?:es|ing)?|counts?|steps?)(?: up)? (?:in|by) (?:steps of |intervals of )?(\d+(?:\.\d+)?|\w+)s?$/i, "use steps of $2 in the table"],
  [/^(?:write|rewrite|put|express|give)(?: me)? (?:this|it|that|the equation|the formula) (?:as|in the form) ([a-z]) (?:equals|=|is)(?: something| \.+| \?)?$/i, "rearrange to make $1 the subject"],
  [/\b(\d+|one|two|three|four|five|six) decimals\b/gi, "$1 decimal places"], [/^show (?:that|this) (?=(?:correct|rounded|as|to|in|with) )/i, "show it "],
  // Pronouns that would be read as the number i.
  [/\b(can|could|do|did|should|would|will|may|might|must|if|when|that|have|am) i (?=[a-z]{3,})/gi, "$1 we "],
  [/^(?:do|make|try|use|have|run|work) (?:it|that|this)(?: out)? (from|between) (.+?) (to|and) (.+?)(?: instead)?$/i, "change the limits to $2 and $4"],
  [/^take (.+) off (?:the |this |my )?(graph|plot|picture)$/i, "remove $1 from the $2"],
  [/^(?:go|count|step)(?: up)? in halves$/i, "use steps of 0.5"], [/^(?:go|count|step)(?: up)? in quarters$/i, "use steps of 0.25"], [/^(?:go|count|step)(?: up)? in tenths$/i, "use steps of 0.1"],
  [/^(?:go|count|step)(?: up)? in (one|two|five|ten|hundred)s$/i, "use steps of $1"], [/^(?:go|count|step)(?: up)? in (?:steps of |intervals of )?(\d+(?:\.\d+)?)s?$/i, "use steps of $1"],
  [/^what (?:is|are) (.+?) (?:multiplied|timesed) by\??$/i, "coefficient of $1"],
  // "Turn the grid off" is "turn off the grid".
  [/\b(turn|switch|take|put|zoom|scale|bring|blow) (the|this|my|those|that|its) ((?:x |y )?(?:grid ?lines?|grid|ax[ei]s|labels?|numbers|graph|picture|view|curve|plot)) (off|on|back|out|in|away|up|down)\b(?! (?:(?:to|by|from|the|a|an|one|two|three|four|five|six|seven|eight|nine|ten|with|into|at|on)\b|-?\d))/gi, "$1 $4 $2 $3"],
  [/^i (?:do not|don'?t|no longer|really do not|really don'?t) (?:want|need|like) (?:to see )?(?=(?:the|any|this|that|those|these|grid|ax[ie]s|labels|numbers)\b)/i, "hide "],
  [/\bd\.p\.?(?=\s|$)/gi, "decimal places"], [/\bs\.f\.?(?=\s|$)/gi, "significant figures"], [/\b(round\b.* )(\d+|one|two|three|four|five|six) places\b/gi, "$1$2 decimal places"], [/\bavg\b/gi, "average"],
  [/\b(\d+) ?C ?(\d+)\b/g, "$1 choose $2"], [/\b(\d+) ?P ?(\d+)\b/g, "arrangements of $2 from $1"],
  [/\b1st\b/gi, "first"], [/\b2nd\b/gi, "second"], [/\b3rd\b/gi, "third"], [/\blim\b/gi, "limit"],
  [/^(show|make|have|let|set|take|use|change)( me)? (?:the )?(x|y)(?: values)? (?:to )?(?:go |run |be )?(from|between)\b/i, "set the $3 axis $4"], [/^(?:the )?(x|y)[ -]axis (from|between)\b/i, "set the $1 axis $2"],
  [/\b([xyz])-(?=(?:intercepts?|ax[ie]s|coordinates?|values?|direction)\b)/gi, "$1 "], [/\b(turning|stationary|critical|end|mid|cross|re|anti|step)-(?=[a-z])/gi, "$1 "],
  [/\b(what|where|who|how|when|that|there|it|he|she|here)'s\b/gi, "$1 is"], [/\b(what|where|how|that)s\b(?= (?:the|a|an|this|that|it|its|my|x|y|happening|going)\b)/gi, "$1 is"], [/\bi'd like\b/gi, "i would like"], [/\b(i|you|we|they)'d\b/gi, "$1 would"], [/\b(i|you|we|they|it|that)'ll\b/gi, "$1 will"],
  [/\bi'm\b|\bim\b(?= (?:trying|looking|not|after|stuck))/gi, "i am"], [/\b(you|we|they)'re\b/gi, "$1 are"], [/\b(i|you|we|they)'ve\b/gi, "$1 have"], [/\bcan(?:'|no|)t\b/gi, "can not"], [/\bwon't\b/gi, "will not"], [/\b(do|does|did|is|are|was|has|have|would|could|should)n'?t\b/gi, "$1 not"], [/\blet's\b|\blets\b/gi, "let us"],
  [/\bw\.? ?r\.? ?t\b\.?/gi, "with respect to"], [/\bi\.?e\.?(?=[\s,])/gi, "that is"], [/\bpl(?:s|z|ease?)\b/gi, "please"], [/\b(?:cos|coz|cuz)(?= (?:i|it|we|you)\b)/gi, "because"],
  [/\beqns\b|\beqs\b/gi, "equations"], [/\beqn?\b\.?/gi, "equation"], [/\bexprs?\b/gi, "expression"], [/\bfunc\b|\bfcn\b|\bfxn\b/gi, "function"], [/\bfuncs\b/gi, "functions"], [/\bpts\b/gi, "points"], [/\bpt\b/gi, "point"], [/\bcoeffs?\b|\bcoefs?\b/gi, "coefficient"], [/\bsol(?:n|ns|s)\b/gi, "solutions"],
  [/\bcalc\b/gi, "calculate"], [/\bsimp\b/gi, "simplify"], [/\bfactor?i?s?\b(?= (?:this|it)\b)/gi, "factorise"], [/\bcoords?\b/gi, "coordinates"], [/\bquad\b/gi, "quadratic"], [/\bpoly\b/gi, "polynomial"], [/\bapprox\b/gi, "approximately"], [/\bthru\b/gi, "through"], [/\bvals?\b/gi, "values"], [/\bderivs?\b/gi, "derivative"],
  [/\bstat(?:ionary|ionery|ionry)? pts\b/gi, "stationary points"], [/\bneg\b/gi, "negative"], [/\bintegr8\b/gi, "integrate"], [/\bprob\b(?= (?:of|that))/gi, "probability"], [/\bperp\b/gi, "perpendicular"], [/\bdiff\b(?= between)/gi, "difference"], [/\bgrad\b(?! f)/gi, "gradient"], [/\basymps?\b/gi, "asymptotes"],
];

/** Slips that could be nothing else. */
const SLIPS: Record<string, string> = Object.fromEntries((
  "differenciate:differentiate diferentiate:differentiate differentate:differentiate diffrentiate:differentiate differntiate:differentiate diffrenciate:differentiate deferentiate:differentiate differentiat:differentiate defferentiate:differentiate differentiatie:differentiate differintiate:differentiate " +
  "derivitive:derivative derivitave:derivative dirivative:derivative derivate:derivative derivativ:derivative derivatve:derivative deriviative:derivative derivitives:derivatives deravative:derivative derrivative:derivative " +
  "intergrate:integrate intergral:integral integrat:integrate intigrate:integrate integerate:integrate integrel:integral intregral:integral intergration:integration integeral:integral intagrate:integrate " +
  "factorse:factorise factrise:factorise facterise:factorise factorice:factorise factories:factorise fatorise:factorise factoris:factorise factoise:factorise facorise:factorise " +
  "substract:subtract plto:plot polt:plot aera:area ares:area compair:compare compear:compare intercpets:intercepts interscetion:intersection shdae:shade simplfy:simplify simplyfy:simplify simplifiy:simplify simplifie:simplify simplfiy:simplify simlify:simplify simpilfy:simplify simplefy:simplify " +
  "exapnd:expand expnad:expand epxand:expand expland:expand slove:solve sovle:solve solv:solve solvee:solve " +
  "grpah:graph gragh:graph graf:graph grahp:graph garph:graph skecth:sketch scetch:sketch sketh:sketch plott:plot " +
  "eqaution:equation equasion:equation equaton:equation equatoin:equation euqation:equation expresion:expression expession:expression funtion:function fucntion:function funciton:function fuction:function functoin:function " +
  "tangant:tangent tanget:tangent tangnet:tangent tangeant:tangent gradiant:gradient graident:gradient gradeint:gradient grandient:gradient " +
  "assymptote:asymptote asymtote:asymptote asymptope:asymptote asymptot:asymptote assymptotes:asymptotes asymtotes:asymptotes asymptopes:asymptotes assymtotes:asymptotes asymtopes:asymptotes " +
  "intecept:intercept interecpt:intercept intercpt:intercept intecepts:intercepts intersecton:intersection interesection:intersection intersction:intersection intersecion:intersection " +
  "stationery:stationary stationry:stationary staionary:stationary turing:turning turnning:turning maxium:maximum maximun:maximum maxmum:maximum minium:minimum minumum:minimum mininum:minimum minimun:minimum " +
  "quadradic:quadratic quadratc:quadratic qudratic:quadratic polinomial:polynomial polynomal:polynomial polynominal:polynomial calulate:calculate caculate:calculate calcualte:calculate claculate:calculate calculat:calculate " +
  "subsitute:substitute substitue:substitute substitude:substitute subtitute:substitute substiute:substitute coeficient:coefficient coefficent:coefficient coefficeint:coefficient " +
  "determinent:determinant determinate:determinant matirx:matrix martix:matrix invers:inverse inverce:inverse " +
  "probablity:probability probabilty:probability propability:probability varience:variance vairance:variance deviaton:deviation deviatoin:deviation averge:average avarage:average meidan:median " +
  "infinty:infinity infinate:infinity limt:limit limi:limit aproaches:approaches approches:approaches domian:domain doman:domain ragne:range " +
  "tabel:table tabl:table zom:zoom incerease:increase symetry:symmetry symmetery:symmetry simmetry:symmetry symetrical:symmetrical inflexon:inflexion inflecion:inflection inflextion:inflection " +
  "decimel:decimal desimal:decimal fracton:fraction frction:fraction remaider:remainder rearange:rearrange rearange:rearrange rearrnage:rearrange inequalty:inequality " +
  "sqare:square squre:square sqaure:square compleat:complete compelte:complete vertx:vertex rooots:roots roos:roots curv:curve cruve:curve wher:where whre:where waht:what teh:the hte:the fidn:find fnid:find shwo:show sohw:show"
).split(" ").map((pair) => pair.split(":") as [string, string]));

const MANNERS = [
  /^(?:um+|uh+|er+m?|ah+|oh|hmm+|ok(?:ay)?|so|well|now|alright|all right|right|yeah|yes|and|but|also(?! (?:plot|draw|graph|sketch)\b| show (?!me\b|the\b|its?\b|how\b|any\b|all\b|where\b|what\b|when\b|that\b|this\b|my\b|your\b))|then|next|finally|lastly|firstly|first|secondly|second(?=,)|hey|hi|hello|mathlab|dude|mate|just|actually|basically|like)\b[\s,.]*/i,
  /^(?:please|kindly|quickly|go ahead and|try to|try and|help me (?:to )?(?=\w)|i need help (?:to |with )?|let us|let me)\b[\s,]*/i,
  /^(?:can|could|would|will|may|might) (?:you|we|i|u|mathlab)(?: please| kindly| just| maybe| possibly| also| now| then| help me(?: to)?| tell me how to| be able to)*\b[\s,]*/i,
  /^(?:would|do) you mind\b[\s,]*/i, /^is it possible (?:for you )?to\b[\s,]*/i, /^(?:are you able|would it be possible|is there (?:a|any) way) to\b[\s,]*/i,
  /^i (?:would|want|need|am|have|think|wonder|wish|was)(?: really| just| also| now| still)?(?: like| love| trying| wondering| hoping| looking| going| supposed| asked| meant| told)?(?: for)?(?: you| mathlab| us| we)?(?: to| if you (?:can|could))?(?: be able to)? (?=(?:know|see|find|work|get|make|have|draw|plot|graph|solve|do|show|calculate|differentiate|integrate|simplify|expand|factori[sz]e|compare|check|understand|figure|determine|mark|add|zoom|look|where|what|how|the|it|this|a|an)\b)/i,
  /^i(?: really| just)? (?:want|need|would like)(?: to (?:have|know|see|find))? (?=\S)/i,
  /^(?:my (?:teacher|homework|question|worksheet|book) (?:says|asks|wants me|told me|asks me|is)(?: to)?|the question (?:is|says|asks|asks me)(?: to)?|(?:my|the) (?:task|job|question) is to|for (?:my )?homework i (?:have|need) to)\b[\s,:]*/i,
];
const CLOSERS = /[\s,]*\b(?:please|thanks|thank you|thx|ta|cheers|for me|for us|if you (?:can|could|would|do not mind)|if possible|if that is ok(?:ay)?|now|quickly|real quick|okay|ok|mate|when you can|when you are ready|as well|too|or something|or whatever|asap)$/i;
const CLOSING = /[\s.,!?;:]+$/;

/** Takes off everything that only softens or introduces a request. */
export function withoutManners(written: string): string {
  let text = written.trim();
  for (let changed = true; changed; ) {
    changed = false;
    for (const pattern of MANNERS) {
      const rest = text.replace(pattern, "");
      if (rest !== text && rest.trim() !== "") [text, changed] = [rest.trim(), true];
    }
  }
  for (;;) {
    const rest = text.replace(CLOSING, (end) => (/[a-z\d)]!$/i.test(text) && /^!$/.test(end) && !/ /.test(text) ? end : "")).replace(CLOSERS, "");
    if (rest === text || rest.trim() === "") return text;
    text = rest.trim();
  }
}

/** Ordinary words that are a slip away from a mathematical one, and are what they say. */
const ORDINARY = new Set(("with within width this that then there their where were what when which while since sing single make take give from into have does same than them time times value phone alone gone bone came game stable able cable fable weight light eight night " +
  "draws grape carve serve nerve verse reverse converse limited sold solved solves tangents turned turns burning other could would should form more cute fine mine nine wine side size pilot blot slot unit units about again after before because think thing things thanks " +
  "words word work works lunch dinner sandwich station people never ever every even seven eleven often open upon only once other another house home horse hours pages page please place places green great grade trade shade share shape sharp learn heard heart hear near year " +
  "head read lead real deal meal seal heal team term terms tree three these those hose nose rose rise wise side wide hide ride guide glide slide solid valid video radio ratio pants plant planet plane train brain grain rain main pain gain paint print price prize " +
  "music magic basic logic topic tonic comic post cost lost most host coast toast roast boat coat goat float flat flag flap clap slap snap swap trap strap wrap step stop shop ship chip whip chop drop crop prop dogs frogs cats dog cat hungry angry lunch bunch " +
  "country county county court short sport sports support report import expert export except accept concept context content contest contact extract abstract contrast control patrol").split(" "));

/** Whether one word is the other with a letter missed out, put in twice or swapped, or with the wrong vowel, or "z" for "s". */
function isPlainSlip(word: string, meant: string): boolean {
  if (word.length !== meant.length) return Math.abs(word.length - meant.length) === 1 && slips(word, meant) === 1;
  const wrong = [...word].flatMap((c, i) => (c === meant[i] ? [] : [i]));
  if (wrong.length === 1) {
    const [a, b] = [word[wrong[0]!]!, meant[wrong[0]!]!];
    return (/[aeiouy]/.test(a) && /[aeiouy]/.test(b)) || (/[szc]/.test(a) && /[szc]/.test(b));
  }
  return wrong.length === 2 && wrong[1] === wrong[0]! + 1 && word[wrong[0]!] === meant[wrong[1]!] && word[wrong[1]!] === meant[wrong[0]!];
}

/** The word this was most likely meant to be. Null when it is a word already, or like nothing. */
function guessAt(word: string): { word: string; isPlain: boolean } | null {
  if (word.length < 5 || isKnown(word) || ORDINARY.has(word) || isQuiet(word)) return null;
  const singular = word.replace(/(?:es|s|ing|ed)$/, "");
  if (KNOWN_WORDS.has(singular) || KNOWN_WORDS.has(`${singular}e`) || KNOWN_WORDS.has(`${singular}s`)) return null;
  const allowed = word.length >= 8 ? 2 : 1;
  let best: { word: string; off: number } | null = null;
  let isTied = false;
  for (const known of KNOWN_WORDS) {
    if (known.length < 4 || Math.abs(known.length - word.length) > allowed) continue;
    // People rarely get the first letter wrong, so "books" isn't "looks".
    if (known[0] !== word[0] && !(known[0] === word[1] && known[1] === word[0])) continue;
    // "Eigenvecters" is a slip away from "eigenvectors", though only the singular is known.
    for (const form of word.endsWith("s") && !known.endsWith("s") ? [known, `${known}s`] : [known]) {
      const off = slips(word, form);
      if (off > allowed) continue;
      if (!best || off < best.off) [best, isTied] = [{ word: form, off }, false];
      else if (off === best.off && form !== best.word) isTied = true;
    }
  }
  return best && !(isTied && best.off > 1) ? { word: best.word, isPlain: !isTied && isPlainSlip(word, best.word) } : null;
}

export function normalise(written: string): Normalised {
  let text = written.replace(/[’‘`]/g, "'").replace(/[“”]/g, "\"").trim();
  for (const [pattern, full] of SHORT) text = text.replace(pattern, full);
  let repairs = 0;
  text = text.replace(/[a-z]{3,}/gi, (word) => {
    const right = Object.hasOwn(SLIPS, word.toLowerCase()) ? SLIPS[word.toLowerCase()]! : null;
    if (right === null || right === word.toLowerCase()) return word;
    repairs += 1;
    return right;
  });
  text = tidy(text);
  // A word the mathematics already knows isn't misspelt.
  const strange = new Set(tokenise(text).flatMap((t) => (t.kind === "word" ? [t.word] : [])));
  const guesses: Normalised["guesses"] = [];
  text = text.replace(/[a-z]{5,}/gi, (word) => {
    const lower = word.toLowerCase();
    const meant = strange.has(lower) ? guessAt(lower) : null;
    if (meant === null) return word;
    guesses.push({ from: lower, to: meant.word, isPlain: meant.isPlain });
    return meant.word;
  });
  return { text, repairs, guesses };
}

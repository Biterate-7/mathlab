/**
 * Everyday ways of asking for things MathLab can do, each turned into the
 * instruction that means the same. "Where does it cross the x axis" is
 * "find the intercepts of this".
 */

/** What is being asked about. "It" when nothing is named. */
const S = "(.+?)";
const WHEN = "(?:when|if|where|at|for|as|with)";
const thing = (words: string | undefined): string =>
  words === undefined || /^(?:it|this|that|the (?:function|graph|curve|line|expression|equation|parabola|value|whole thing)|this (?:function|graph|curve|line|expression|equation|parabola))$/i.test(words.trim()) ? "this" : words.trim();

type Rule = [RegExp, (...parts: (string | undefined)[]) => string];
const rule = (source: string, say: Rule[1]): Rule => [new RegExp(`^(?:${source})$`, "i"), say];

/** The numbers people add up, by the kth of them. */
const NUMBERS: [RegExp, string][] = [[/^square/i, "k squared"], [/^cube/i, "k cubed"], [/^odd/i, "open bracket 2 k minus 1 close bracket"], [/^even/i, "2 k"], [/^/, "k"]];

const RULES: Rule[] = [
  // Where it meets the axes, and where it is nothing.
  rule(`(?:(?:(?:at )?(?:what|which) points?|(?:find |show me )?where|when)(?: does| do| is| will)|does|will) ${S} (?:cross|cut|meet|hit|touch|intersect|reach)(?:ing|es|s)?(?: (?:with|the|both|either|its|[xy]))*(?:[- ]ax[ie]s)`, (s) => `find the intercepts of ${thing(s)}`),
  rule(`(?:where|when|for (?:what|which) values? of [a-z])(?: does| is| will) ${S} (?:(?:equal(?: to)?|be|cross|reach|hit) )?(?:zero|0|nothing|nought)`, (s) => `find the zeros of ${thing(s)}`),
  rule(`(?:what|which) values? of [a-z] (?:make|makes|give|gives) ${S} (?:equal(?: to)? )?(?:zero|0|true|work)`, (s) => `find the zeros of ${thing(s)}`),

  // Shape.
  rule(`(?:is|are) ${S} (?:an? )?(?:even|odd|symmetric|symmetrical)(?: (?:or|and) (?:even|odd|neither|not))?(?: function)?(?: or (?:neither|not))?`, (s) => `find the symmetry of ${thing(s)}`),
  rule(`(?:does|has) ${S} (?:have |got )?(?:any |rotational |line |reflective )*symmetry`, (s) => `find the symmetry of ${thing(s)}`),
  rule(`(?:where|when|what)(?: is| are| does)? ${S} (?:(?:at|is) )?(?:(?:its|the|a) )?(?:flat|level|highest|lowest|biggest|smallest|largest|greatest|peak|top|bottom|maximum|minimum|max|min|stationary|turn(?: round| around)?|stop (?:rising|falling|increasing|decreasing|growing))`, (s) => `find the turning points of ${thing(s)}`),
  rule(`(?:what is|what's|find|where is|where's|get|give me|show me|what are) (?:the |its )?(?:highest|lowest|greatest|largest|biggest|smallest|least|max(?:imum)?|min(?:imum)?|peak)(?: (?:points?|values?))?(?: (?:of|on|for|that) ${S})?(?: can (?:be|reach|get(?: to)?|have))?`, (s) => `find the turning points of ${thing(s)}`),
  rule(`(?:what is|what's) the (?:highest|lowest|greatest|largest|biggest|smallest|least|most) (?:value )?(?:that )?${S} (?:can|could|will) (?:be|reach|get(?: to)?|have|take)`, (s) => `find the turning points of ${thing(s)}`),
  rule(`(?:is|when is|where is|where does|when does|does) ${S} (?:go(?:ing)? (?:up|down)|ris(?:e|ing)|fall(?:ing)?|increas(?:e|ing)|decreas(?:e|ing)|grow(?:ing)?)(?: (?:or|and) .+)?`, (s) => `find the monotonicity of ${thing(s)}`),
  rule(`(?:does|where does|has|when does) ${S} (?:have |got )?(?:any |an )?(?:asymptotes?|blow up|shoot off|go to infinity|become infinite)`, (s) => `find the asymptotes of ${thing(s)}`),

  // How it changes.
  rule(`how (?:fast|quickly|steeply|rapidly|much) (?:does|is|do) ${S} (?:chang|grow|increas|ris|fall|decreas|climb|mov)(?:e|es|ing|s)?(?: ${WHEN} (.+))?`, (s, at) => `find the gradient of ${thing(s)}${at ? ` at ${at}` : ""}`),
  rule(`how steep is ${S}(?: ${WHEN} (.+))?`, (s, at) => `find the gradient of ${thing(s)}${at ? ` at ${at}` : ""}`),
  rule(`(?:(?:find|what is|what's|get|work out|calculate|give me|show me) )(?:the |its )?(?:rate of change|slope|steepness|slope function|instantaneous rate of change)(?: of ${S})??(?: ${WHEN} (.+))?`, (s, at) => `find the gradient of ${thing(s)}${at ? ` at ${at}` : ""}`),
  rule(`(?:(?:find|what is|what's|get|work out|calculate) )(?:the )?(?:gradient|slope) of the tangent(?: (?:to|of) ${S})??(?: ${WHEN} (.+))?`, (s, at) => `find the gradient of ${thing(s)}${at ? ` at ${at}` : ""}`),
  rule(`(?:derive|take the derivative of|do the derivative of|get the derivative of|what does ${S} differentiate to|(?:what is|what's|find) d ?y (?:by|over|/) ?d ?x)(?: ${S})?`, (a, b) => `differentiate ${thing(b ?? a)}`),
  rule(`(?:anti ?differentiate|undo the (?:derivative|differentiation) of|work backwards from|find the primitive of|what differentiates to|what has the derivative) ${S}`, (s) => `integrate ${thing(s)}`),
  rule(`(?:find|what is|what's|get|work out|calculate|give me|show me) (?:the |its )?(?:indefinite )?(?:integral|antiderivative|anti-derivative)`, () => "integrate this"),
  rule(`(?:walk|talk|take|run|go|step) (?:me |us )?through (?:this|it|that)(?: (?:step by step|slowly|again))?`, () => "show the steps"),
  rule(`(?:how (?:much|big|large) is (?:the )?area|how much area is there|what area is) (?:under|below|beneath) ${S}`, (s) => `find the area under ${thing(s)}`),

  // What happens far away, or near somewhere.
  rule(`what (?:happens|does ${S} (?:do|approach|tend to|go to|become|get close to))(?: to ${S})? (?:as|when) ([a-z]) (?:gets?|becomes?|goes|is|grows) (?:(?:very|really|infinitely) )?(?:large|big|huge)(?:r and (?:larger|bigger))?`, (a, b, x) => `find the limit as ${x} tends to infinity of ${thing(a ?? b)}`),
  rule(`what (?:happens|does ${S} (?:do|approach|tend to|go to|become|get close to))(?: to ${S})? (?:as|when) ([a-z]) (?:gets? (?:close|closer|near|nearer) to|approaches|tends to|goes to|heads (?:to|towards)|nears) (.+)`, (a, b, x, to) => `find the limit as ${x} tends to ${to} of ${thing(a ?? b)}`),
  rule(`(?:where|when|for (?:what|which) (?:values?(?: of )?)?[a-z]?) ?(?:is|does) ${S} (?:un)?(?:defined|valid|exist|make sense|work)`, (s) => `find the domain of ${thing(s)}`),
  rule(`(?:what|which) (?:values?(?: of [a-z])?|numbers?|inputs?|x values) (?:can|may|could) (?:(?:i|you|we) (?:put in(?:to)?|use(?: in| for)?|give|feed(?: in| into)?)|[a-z] (?:take|be|have)|(?:go|be put) in(?:to)?)(?: ${S})?`, (s) => `find the domain of ${thing(s)}`),
  rule(`(?:what|which) (?:values?|numbers?|heights?|outputs?|y values)(?: can| does| will| could) ${S} (?:take(?: on)?|have|reach|give|produce|output|be|get|return)`, (s) => `find the range of ${thing(s)}`),

  // Written another way.
  rule(`(?:break|split) ${S} (?:up |down |apart )?(?:into|in) (?:its )?factors`, (s) => `factorise ${thing(s)}`),
  rule(`(?:write|express|put|rewrite) ${S} (?:as (?:a )?product(?: of (?:its |two )?factors)?|(?:in|into|with|using) brackets|in factori[sz]ed form)`, (s) => `factorise ${thing(s)}`),
  rule(`(?:what (?:are|is) the factors? of|take out (?:the |a )?common factors?(?: (?:of|from|in))?|pull out (?:the |a )?(?:common )?factors?(?: (?:of|from|in))?)(?: ${S})?`, (s) => `factorise ${thing(s)}`),
  rule(`(?:how|what) does ${S} factori[sz]e(?: (?:to|into))?`, (s) => `factorise ${thing(s)}`),
  rule(`multiply ${S} out`, (s) => `expand ${thing(s)}`),
  rule(`(?:open|clear|multiply out|get out of|do)(?: up)? (?:all )?(?:the |those |these )?brackets(?: (?:in|of|from) ${S})?`, (s) => `expand ${thing(s)}`),
  rule(`(?:write|express|put|rewrite) ${S} without (?:the |any )?brackets`, (s) => `expand ${thing(s)}`),
  rule(`(?:clean|tidy|neaten|sort|shorten|boil)(?: up| down| out)? ${S}?(?: up| down| out)?`, (s) => `simplify ${thing(s)}`),
  rule(`make ${S} (?:simpler|shorter|neater|nicer|tidier|as simple as possible)`, (s) => `simplify ${thing(s)}`),
  rule(`(?:can|does|could|will|how does) ${S} (?:be simplified|simplify|be made simpler)(?: (?:further|at all|down|any more|any further))?`, (s) => `simplify ${thing(s)}`),
  rule(`(?:write|express|put|rewrite) ${S} (?:more simply|in (?:its |the )?simplest (?:form|terms))`, (s) => `simplify ${thing(s)}`),

  // For a letter.
  rule(`(?:what's|(?:what|which)(?: values?(?: of)?)?(?: is| does| could| can| must| should)?) ([a-df-hj-z])(?: be| equal| equal to| have to be)?`, (x) => `solve for ${x}`),
  rule(`(?:get|leave|have) ([a-z]) (?:on its own|by itself|alone)(?: in ${S})?`, (x, s) => `make ${x} the subject${s ? ` of ${thing(s)}` : ""}`),
  rule(`(?:what (?:is|does|do i get|do we get|do you get|happens)|what's|how (?:much|big|large|high) is|work out|find) (?:to )?(?:${S} )??(?:(?:worth|equal|equal to|come to|give|be|value|from this) )?${WHEN} ([a-z]) (?:is|equals|is equal to|=) (.+)`, (s, x, v) => `evaluate ${/^[a-z]$/i.test(s ?? "") ? "this" : thing(s)} at ${x} equals ${v}`),
  rule(`try ([a-z]) (?:equals|=|as|is) (.+)`, (x, v) => `substitute ${v} for ${x}`),
  rule(`(?:plug|put|sub|stick|pop) (.+?) in(?:to ${S})? for ([a-z])`, (v, s, x) => `substitute ${v} for ${x}${s ? ` in ${thing(s)}` : ""}`),
  rule(`let ([a-z]) (?:be|equal|=) (.+?) in ${S}`, (x, v, s) => `substitute ${v} for ${x} in ${thing(s)}`),

  // Its value.
  rule(`(?:what(?:'s| is) the (?:answer|result|value|total)(?: (?:to|of) ${S})?|what does ${S} (?:equal|come to|make|add up to|work out (?:as|to|at)|total)|how much is ${S}|(?:work|figure) ${S} out)`, (a, b, c, d) => `evaluate ${thing(a ?? b ?? c ?? d)}`),
  rule(`(?:add up|total|sum) ${S}(?= from )(.+)`, (s, range) => `evaluate the sum of ${thing(s)}${range}`),

  rule(`(?:(?:find|what is|what's|work out|calculate|get|evaluate) the (?:sum|total) of|sum|add up|add(?: together)?|total) (?:up )?(?:the )?first (.+?) (?:(square|cube|odd|even|natural|whole|counting|positive)d? (?:numbers|integers)|(squares|cubes|numbers|integers))`, (n, kind, noun) => `evaluate the sum of ${NUMBERS.find(([name]) => name.test((kind ?? noun)!))![1]} from k equals 1 to ${n}`),
  rule(`(?:does|will) ${S} (?:converge|diverge)(?: or (?:converge|diverge|not))?`, (s) => `visualise ${thing(s)} as a running total`),
  rule(`(?:find|list|give|show|write (?:down|out)|get|what are)(?: me)?(?: all)? the values of ${S} ((?:for|from|between) .+)`, (s, range) => `make a table of ${thing(s)} ${range}`),

  // A solid is drawn with its volume and area beside it.
  rule(`(an? (?:cube|cuboid|box|sphere|ball|cylinder|cone) (?:with|of|having|whose|radius|height|measuring|\\d).*)`, (solid) => `draw ${solid}`),
  rule(`(?:(?:what is|what's|find|work out|calculate|get|give me) )?(?:the )?(?:volume|surface area|area|volume and surface area) of (an? (?:cube|cuboid|box|sphere|ball|cylinder|cone)\\b.*)`, (solid) => `draw ${solid}`),

  // Its graph.
  rule(`a (?:graph|plot|sketch|picture) of ${S}`, (s) => `plot ${thing(s)}`),
  rule(`(?:what does ${S} look like|show(?: me)? what ${S} looks like|(?:let me see|can i see|i want to see|give me) a (?:picture|graph|plot) of ${S}|draw ${S} out)`, (a, b, c, d) => `plot ${thing(a ?? b ?? c ?? d)}`),
];

/** The instructions these words could stand for, likeliest first. */
export function rephrased(text: string): string[] {
  const t = text.replace(/\s+/g, " ").trim();
  return RULES.flatMap(([pattern, say]) => {
    const m = pattern.exec(t);
    return m ? [say(...m.slice(1))] : [];
  });
}

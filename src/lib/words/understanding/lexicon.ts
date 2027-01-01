/**
 * The ideas MathLab knows words for. Each has a name, and every way of saying
 * it that means the same. To teach MathLab another way of putting something, add
 * it here. Words are compared by their stems, so "increasing", "increases" and
 * "increased" need writing once, and longer phrases win over shorter ones.
 *
 * An idea on its own decides nothing. What someone wants comes from the ideas
 * that appear together, which is the business of `intents.ts`.
 */
export const LEXICON = {
  // ------------------------------------------------ asking for something
  find: `find|find out|calculate|work out|determine|compute|get|give|tell|list|identify|locate|state|spot|see|know|figure out|obtain|look for|discover|provide|what|which|how|want|need|look at|let me see|let me know|
    read off|pick out|establish|search for|check|test|explore|investigate|discuss|describe|report|analyse|analyze|study|examine|do|go|take|is there|are there|have|happen|start|ask|say|use|apply|perform|carry out|run|try|put|write down|write out`,
  show: "show|display|reveal|present|bring up|let me look at|demonstrate|illustrate|represent",
  mark: "mark|label|highlight|pinpoint|put a dot|put dot|put a point|indicate|annotate|circle|flag|point out|add label|put label|show label|add dot|add marker|add point|emphasise|dot|show where|tag|identify on|mark on|label on",
  make: "make|break|break up|break down|split|create|build|construct|produce|generate|turn into|convert|convert to|change to|write|rewrite|express|put into|put it into|give in|transform into|separate|split up|resolve|put in|recast|rephrase|separate into|set|made|be made|stick|pop|throw|whack|bung",
  where: "where|at what point|at which point|when|for what value|for which value|for what x|what value|which value|what value of x|which value of x|what x|which x|at what x|at which x|whereabouts|position|location|place|coordinate|value|which point|what point|what interval|which interval|on what interval|over what interval|for what interval|which x value|what x value|which of the value|over which value|over which value of x|over what value|over what value of x|for which x value|on which part|which part|what part",
  subject: "function|curve|line|expression|equation|parabola|quadratic|cubic|polynomial|formula|relation|thing|one|object|inequality|trig|trigonometric|maths|math|problem|question|fraction|rational|algebraic|exponential|logarithmic",
  answer: "answer|result|outcome|output from",

  // -------------------------------------------------------------- algebra
  simplify: `simplify|simpler|simplest|simplification|simple form|tidy|tidy up|neaten|neater|tidier|clean up|clean|reduce|collect like term|collect the like term|combine like term|combine the like term|gather like term|gather term|cancel down|
    cancel|shorten|shorter|condense|boil down|lowest term|less complicated|less messy|easier form|nicer|nicer form|compact|as simple as possible|collect the term|collect term|streamline|gather up like term|collect up like term|gather up|neatly|more neatly|shorter way|simpler way|shorter way to write|simpler way to write|easier way to write|tidily|shorter version|simpler version|make simpler|make easier|cut down|trim|merge the term|merge like term|put together like term|add like term|group like term|group the term|sort out|basic form|reduced form|gather up the term|easier to write|nicest form|put like term together|put the like term together|like term together|bring like term together|like term|as short as|as short as possible|as short as you can|any simpler`,
  expand: `expand|multiply out|remove the bracket|get rid of the bracket|open the bracket|open up the bracket|open bracket|without bracket|without the bracket|without any bracket|expansion|distribute|clear the bracket|foil|times out|
    take away the bracket|take out the bracket|lose the bracket|break open|break the bracket|multiply the bracket|multiply everything out|multiply it out|multiply this out|multiply bracket|expanded form|undo the bracket|eliminate the bracket|multiply the bracket together|multiply bracket together|break open the bracket|time out the bracket|multiply through|open out|rid of bracket|no bracket|expand out|out of bracket|take out of bracket|multiplied out`,
  factorise: `factorise|factor|factorisation|factorising|factored form|factorised form|into bracket|common factor|as a product|product of factor|put in bracket|put bracket|back into bracket|in bracket|simpler factor|linear factor|into factor|
    take out the common factor|pull out|into a product|write with bracket|using bracket|as bracket|two bracket|turn into bracket|change into bracket|convert into bracket|put into bracket|put back into bracket|back in bracket|double bracket|in double bracket|into double bracket|factor out|take out a factor|undo the expansion|reverse of expand|unexpand|multiply to give|multiply to make|multiply together to give|multiply together to make|product form|as factor|pull apart|pull apart into factor|take apart into factor`,
  square: "complete the square|completed square|completing the square|completed square form|complete square form|vertex form|turning point form|perfect square form|square completion|to completed square|to completed square form|square completed|complete square|completed the square",
  solve: "solve|solution|satisfy|unknown|hold true|true|crack|make it true|solving|solution set|hold|be this true|what x be|what y be|what x equal|what y equal|what x must be|what x have to be|value of x work|value of y work|x work|make this true|make it work|what value of x work|which value of x work|value of x that work|what x work|what x value work|which x work|value of x make this true|work in both|work for both|satisfy both|work in each|satisfy each|satisfy them both|satisfy these|satisfy this|satisfy it|figure out x|answer for x|answer for y|possible answer|value that satisfy|x equal what|find the unknown|what number be x|make both side equal|both side equal|solution for x",
  zero: "zero|equal zero|be zero|equal to zero|reach zero|become zero|hit zero|vanish|nothing|nought|equal nothing|get to zero|come to zero|turn out zero|is 0|0|set to zero|equate to zero|to zero|make zero",
  equal: "equal|equal to|be equal to|come to|come out as|worth|reach|become|hit|get to",
  rearrange: "rearrange|rearranging|make the subject|the subject|isolate|in term of|by itself|on its own|on one side|transpose for|alone|solve for|change the subject|as the subject|the new subject|on its side|get on its own|get by itself|formula for x",
  substitute: "substitute|substitution of value|plug in|plug|put in|sub in|sub|insert|feed in|stick in|pop in|let",
  evaluate: "evaluate|evaluation|value of|the value|value|work out the value|numerical value|total value|what do i get|what do we get|what be|calculation|do the calculation|do the maths|do the sum|crunch the number",
  divide: "divide|division|quotient|long division|polynomial division|go into|algebraic division|synthetic division|divided|how many time do|long divide",
  remainder: "remainder|left over|leftover|what is left|rest after|remainder theorem|use the remainder theorem|leave over|be left|what is left over|be left over|get left over|what remain|remain when",
  coefficient: "coefficient|number in front|number before|multiplier of|number be in front|in front|number multiply|what multiply|in front of",
  constantterm: "constant term|term without x|independent of x|term independent of x",
  degree: "degree|order of the polynomial|highest power|biggest power|order|largest exponent|highest exponent|biggest exponent|largest power|greatest power|top power",
  partial: "partial fraction|into partial fraction|partial fraction form|partial fraction decomposition|split into fraction|split up into fraction|break into fraction|separate into fraction|separate fraction|simpler fraction|decompose|decomposition|sum of fraction|into two fraction|split the fraction|split fraction|split up the fraction|split up fraction|break the fraction|break up the fraction|separate the fraction|sum of simpler fraction|sum of two fraction|two fraction|two simpler fraction|split up",
  bothsides: "both side|each side|either side|the two side|two side|both side of the equation|each side of the equation|side of the equation",
  inequality: "inequality|inequation",
  simultaneous: "simultaneous|simultaneously|system|system of equation|both equation|pair of equation|at the same time|together|both of them at once|at once|as a pair|as a system|as one system",

  // --------------------------------------------- functions and their graphs
  draw: "draw|sketch|visualise|trace out|plot out|chart|render|draw out|sketch out|graph out",
  plot: "plot|graph|stick on some axis|put on some axis|put on axis|stick on a graph|put on a graph",
  view: "view|window|viewport|look|scroll|pan|look at",
  look: "view the graph|view a graph|view the curve|look like|looks like|appearance|shape of|what shape|visual|visually|picture of|picture|image|diagram|drawing",
  root: "root|zeros|zeroes|zeros of|x value that make zero|real root|root of the equation",
  xaxis: "x axis|horizontal axis|the x axis|x-axis|xaxis|axis of x",
  yaxis: "y axis|vertical axis|the y axis|y-axis|yaxis|axis of y",
  axes: "both axis|two axis|coordinate axis|the axis|axis|either axis",
  xintercept: "x intercept|x-intercept|xintercept|horizontal intercept",
  yintercept: "y intercept|y-intercept|yintercept|vertical intercept",
  intercept: "intercept|axis crossing|axis intercept|crossing of the axis|axis intersection",
  cross: "cross|cut|meet|hit|touch|go through|pass through|crossing|cut through|come across",
  intersect: "intersect|intersection|point of intersection|intersection point|crossing point|meeting point|cross each other|meet each other|cross over|coincide|collide|where they cross|where they meet|overlap|in common|common point|point in common|share a point|be on both|lie on both|have the same value|same value|same height|same place|share|shared|bump into|run into|touch each other|same point|cross at",
  turns: "turn|turn around|turn round|turn back|change direction|flatten|flatten out|flat|level off|level|stop increase|stop rise|stop decrease|stop fall|stop climb|stop go up|stop go down|bend back|momentarily flat|horizontal tangent|reverse direction|switch direction",
  turning: `turning point|stationary point|critical point|extremum|extrema|local extremum|vertex|peak and trough|hill and valley|high and low|stationary|
    stationary value|highest and lowest|lowest and highest|maximum and minimum|minimum and maximum|max and min|min and max|maximum or minimum|
    maximum minimum|max or min|biggest and smallest|largest and smallest|greatest and least|u turn|bottom out|peak out|top out|change from go up to go down|change from go down to go up|highest and lowest point|high and low point|min or max|stop go down and start go up|stop go up and start go down`,
  maximum: "maximum|max|highest|highest point|greatest|largest|biggest|peak|top|top point|tallest|maximum point|maximum value|local maximum|high point|crest|summit|maximise|as big as possible|as large as possible|most|optimise|optimum|optimal|best|how high|how big|how tall|how large|global maximum|absolute maximum|overall maximum|as high as it get|as high as it go|as big as it get|as big as it go",
  minimum: "minimum|min|lowest|lowest point|smallest|least|bottom|bottom point|trough|valley|dip|minimum point|minimum value|local minimum|low point|minimise|as small as possible|how low|how small|global minimum|absolute minimum|overall minimum|as low as it get|as low as it go|as small as it get|as small as it go",
  asymptote: "asymptote|asymptotic|asymptotic line|blow up|shoot off|shoot up|never touch|never reach|never quite reach|never quite touch|get closer and closer to|go to infinity|go off to infinity|explode|become infinite|line it approach|shoot off to infinity|line do the curve approach|line do it approach|line do the graph approach|what line do it approach|line it get close to|get close to but never|closer and closer but never|never cross|never actually touch|never actually reach|get near but never|tend to but never|close to but never",
  domain: "domain|allowed input|valid input|possible input|input|permissible|x value|be allowed|allowed|can x be|can x take|x can be|x can take|can x have|defined|undefined|not defined|make sense|valid|permitted|legal|x value allowed|can i put in|can go in|exist|range of value of x|set of value of x|possible value of x|possible x|value of x be allowed|value of x be possible|input work|what input work|which input work|possible x value|set of possible x value|value x can take|value of x can i put in|value can x be|value can i put in|value of x work|x value work|which value work|what value work|allowed to put in|be allowed to put in|can i use for x|can go into|what x value work|which x value work|what x value work here|x can not be|value x can not be|value x can not take|can not be used|not allowed|break the function|break this function|number go into|number can go into|x allowed to be|what can i put in",
  range: "range|output|possible output|y value|can y take|y can take|can y be|y can be|image of the function|height it can reach|range of the function|value it can take|value it take|can it take|can it output|value can y take|value of y|y value be possible|what y can be|what can y be|possible value of y|possible value of the function|possible y value|output be possible|set of output|value of the function|range of|value can it be|come out of|value come out of|can come out of|can come out|value do y take|set of value do y take|value will y take|come out as y|value can come out|value can it give|what can it give|result can i get|value can i get out|value can i get|what can i get out",
  positive: "positive|above zero|greater than zero|more than zero|bigger than zero",
  negative: "negative|below zero|less than zero|under zero|smaller than zero",
  increase: "increase|go up|go uphill|uphill|rise|climb|ascend|getting bigger|get bigger|grow|slope up|slope upward|head up|go upward|trend up|grow bigger|heading up|heading upward|get higher|on the rise|head uphill|heading uphill",
  decrease: "decrease|go down|go downhill|downhill|fall|drop|descend|get smaller|decay|reduce in value|shrink in value|decline|slope down|slope downward|head down|go downward|trend down|heading down|heading downward|get lower|slide down|on the way down|heading downhill",
  monotonic: "monotonic|monotonicity|increase and decrease|increase or decrease|rise and fall|go up and down|up and down|rise or fall|up or down|behaviour|sign of the gradient|trend",
  symmetry: "symmetry|symmetric|symmetrical|even function|odd function|even or odd|odd or even|line of symmetry|axis of symmetry|mirror image|even odd or neither|rotational symmetry|parity|even|odd|mirror line|look the same on both side|same on both side|reflect onto itself|fold in half",
  inflection: "inflection|point of inflection|inflection point|inflexion|point of inflexion|inflexion point|change concavity|concavity change|change curvature|bend the other way|curve the other way|change from concave|switch concavity|s bend|start bend the other way|change how it bend|bend change|curvature change|curvature switch|change bend|bend switch|change the way it bend|change which way it bend|switch from bend|bend down to bend up|bend up to bend down|from bend down to bend up|from bend up to bend down|from curve down to curve up|from curve up to curve down|switch the way it bend",
  concave: "concave|convex|concavity|concave up|concave down|curve upward|curve downward|bend upward|bend downward|which way it bend|which way do it bend|curvature|which way it curve|bend|cup up|cup down",
  continuous: "continuous|continuity|discontinuity|discontinuous|break in|a break|gap in|jump in|unbroken|have a hole|without lift the pen|without take my pen off|smooth|have any break|any break|have break|it break|any gap|any hole|have hole|a hole|a jump|any jump|have a gap|a gap|draw without lift my pen|draw it without lift my pen|draw it without take my pen off|without lift my pen|without lift your pen|in one go|gap in it|hole in it|jump in it",
  compare: "compare|comparison|contrast|difference between|how do they differ|differ|different|the same|same as|equivalent|identical|versus|side by side|vs|similar|similarity|side by side with|equality|match|equal to each other|one another",
  original: "original|the original|before the change|unmodified|initial|start with|first version|unchanged|old",
  modified: "modified|the modified|new one|updated|edited|transformed|new version|new",

  // ------------------------------------------------------------ calculus
  derivative: `derivative|differentiate|differentiation|differential|diff|deriv|gradient function|slope function|derived function|f prime|f dash|first derivative|find dy by dx|dy by dx|dy over dx|dydx|dy dx|d by dx|dy/dx|derive|
    first differential|gradient formula|differential coefficient|ddx|find dy dx|gradient equation|gradient expression|slope formula|slope equation|expression for the gradient|formula for the gradient`,
  rate: "rate of change|rate|instantaneous rate of change|rate it change|rate at which|how fast|how quickly|how rapidly|how quick|speed|velocity|fast|quickly|rapidly|quick",
  gradient: "gradient|slope|steepness|steep|how steep|incline|rise over run",
  change: "change|vary|alter|move with|switch|swap|swap out|switch out|trade",
  second: "second derivative|double derivative|d2y|second differential|f double prime|differentiate twice|derivative of the derivative|second order derivative|acceleration|double differentiate|differentiate it twice|gradient of the gradient|rate of change of the gradient|rate of change of the derivative",
  third: "third derivative|triple derivative|differentiate three time|third differential",
  twice: "twice|two time|again and again|2 time",
  integral: `integral|integrate|integration|antiderivative|anti derivative|antidifferentiate|anti differentiate|antidifferentiation|reverse differentiation|reverse differentiate|undo the derivative|undo differentiation|primitive|integ|
    indefinite integral|definite integral|opposite of differentiate|reverse of differentiation|differentiate to give|differentiate to get|differentiate to make|whose derivative be|whose gradient be|backward from the derivative|work backward from the derivative|go backward from the derivative|which derivative be|have this as its derivative|with this as its derivative|have this derivative|with this derivative|go back from the derivative|reverse the derivative|undo the differentiation|differentiate to this|do i differentiate to get|do you differentiate to get|have this gradient function`,
  byparts: "by part|integration by part|use part|integrate by part|using integration by part",
  bysubstitution: "by substitution|u substitution|use substitution|integration by substitution|using substitution|by u substitution|reverse chain rule",
  chainrule: "chain rule|product rule|quotient rule|power rule|use the chain rule|use the product rule|use the quotient rule",
  implicit: "implicitly|implicit|implicit differentiation",
  limits: "limit of integration|integration limit|limits|bound of integration|integral limit|bound|upper and lower limit|lower and upper limit|limit of the integral|end point|upper limit|lower limit|top limit|bottom limit|upper bound|lower bound",
  area: "area|region|space|area of the region|size of the region|size of the area|how much area|amount of area|space under|space below|space between|space enclosed|gap between the curve|gap between the graph|gap between two curve|gap between two graph|gap between the two curve|gap between the two graph|gap between these two graph|gap between these two curve|gap between these curve|gap between these graph|how much space",
  under: "under|beneath|below|underneath",
  enclosed: "enclosed|bounded|trapped|enclose|bound by|surrounded|sandwiched|contained|between|caught|captured|held|wedged|squashed",
  shade: "shade|shade in|colour in|fill in|shaded|shading|fill",
  crosssection: "cross section|cross sectional area|area of the cut|area of the slice|area of the cut surface|area of the cross section|cut surface|area where it is cut",
  surfacearea: "surface area|total surface area|area of the surface|outside area|area of the outside|area of the skin|area to paint|surface",
  volume: "volume|how much it hold|much it hold|how much space it take up|much space take up|space it take up|space inside|how much space inside|how much fit inside|how much inside|cubic|capacity|volume of revolution|solid of revolution|volume of solid",
  revolve: "rotate|revolve|spin|revolution|swept|rotation|swing|turn it about|rotated|rotating",
  limit: "limit|limits|tend to|tend towards|approach|get closer to|get close to|get near|head towards|limiting value|limit value|in the long run|settle to|converge to|end behaviour|settle down to|settle on|near to|end up near|heading|heading to|heading towards|this heading|where be this heading|close in on|home in on|end up at|level out at",
  tangent: "tangent|tangent line|the tangent|touching line|line that touch|line touching|just touch|line that just touch|equation of the tangent|tangential line|line that touch the curve|touch the curve at|just graze|line touch the curve|line that graze",
  normal: "normal|normal line|the normal|perpendicular line|line perpendicular|perpendicular to the curve|right angle to the curve|perpendicular|at right angle|right angle to|90 degree to the curve",
  steps: `step|working|step by step|how you get|how you got|show working|show the working|work shown|walk through|walk me through|talk me through|method|full solution|every step|how it be do|how it be done|how to do|show your work|explain how|explain the step|how do you|how do i|explanation of|in stage|stage by stage|line by line|explain|explanation|talk through|see the working out|show the working out|the working out|how did you|how do you get|how come|explain each step|explain every step|each step|how do you work it out|how do i get there|how be that work out|show your method|how do that work|reasoning|where do that come from|how this be worked out|how it be worked out|how that be worked out|how this be work out|how be this worked out|how be this work out`,

  // ----------------------------------------------------- changing a graph
  shift: "shift|translate|move|slide|translation|shifted|translated|displace|raise|lift|push|bump|nudge|hoist|raise up|lift up|push up|bump up",
  reflect: "reflect|flip|mirror|reflection|upside down|invert it|turn it upside down|flip it over|mirror image in the x axis|mirror image in the y axis|reflect in|turn over|turn it over",
  stretch: "stretch|squash|compress|scale|squeeze|elongate|dilate|scale factor|stretched",
  left: "left|to the left|leftward",
  right: "right|to the right|rightward",
  up: "up|upward|higher|vertically|raise|lift",
  down: "down|downward|lower",
  across: "horizontally|horizontal|sideways|across|parallel to the x axis|x direction|in the x direction",
  tall: "vertical|parallel to the y axis|y direction|in the y direction",
  zoom: "zoom|magnify|close up|closer look|closer|look closer|focus|focus on|centre on|center on|zoom on",
  zoomin: "zoom in|zoom in on|magnify|zoom closer|zoom right in|take a closer look|look closer|get closer|closer up|show it closer up|enlarge the middle|magnify the middle|closer|up close|closer view|tighter view|nearer|go in closer|get in closer|move in|come in closer|look more closely|more closely|look closely|closer in",
  zoomout: "zoom out|further out|further away|see more|show more of|wider view|zoom back|zoom back out|pull back|zoom further out|zoom right out|view wider|make the view wider|wider|more of the graph|look further out|more of the curve|further back|move back|back out|more of the picture|bigger picture|see further",
  origin: "origin|centre|center|middle",
  bigger: "bigger|larger|taller|enlarge|increase the size|expand the size|big|large|full size|make big|blow it up|more space|double the size|too small|expand the graph|expand the picture|blow up the graph|blow up the picture|scale up|increase the graph size|graph size bigger|increase size",
  smaller: "smaller|shorter|shrink|reduce the size|decrease the size|small|tiny|less space|compact size|half the size|too big|too large|scale down|decrease the graph size|reduce the graph size|halve the size",
  picture: "graph|plot|chart|diagram|picture|axis|drawing|sketch|figure",
  graphs: "graph|plot|chart|diagram|drawing|sketch|argand diagram|argand|argand plane|complex plane",
  grid: "grid|gridline|grid line|square in the background|background line|graph paper|line in the background",
  numbers: "number on the axis|axis label|axis number|label on the axis|scale number|axis scale|tick label|tick|number along the axis|axis value",
  hide: "hide|take off|turn off|switch off|get rid of|remove|delete|erase|drop|clear|take away|lose|no|without|rub out|disappear|not show|knock off|knock|do not want|take out of|do not show|stop show|away with|no more|ditch|scrap|kill",
  reveal: "show|turn on|switch on|bring back|put back|add|display|unhide|restore|include|put on|put back on|bring up|want to see",
  clearer: "easier to understand|clearer|easier to read|easier to see|more readable|readable|more clear|understandable|make sense of|legible|better|nicer looking|easier on the eye|easier to follow|improve",
  fit: "fit|reset|reset the view|whole thing|see everything|show everything|recentre|recenter|default view|original view|fit everything|see it all|see all of it|see the whole|whole curve|all of it|normal view|autofit|frame|refit|entire|centre it|fit on screen|fit it on the screen|fit it all|fit the whole|all on screen",
  equalscale: "same scale|equal scale|equal axis|square scale|equal scaling|one to one|true shape|proportional",
  add: "add|include|put|overlay|superimpose|also show|also draw|also plot|draw also|throw in|append|insert|on top of|also",
  another: "another|one more|extra|additional|second function|new function|new curve|more",
  slider: "slider|slide bar|slidebar",
  colour: "colour|color|recolour",
  blue: "turn blue|paint blue|in blue|blue", red: "turn red|paint red|in red|red", green: "turn green|paint green|in green|green", violet: "turn violet|paint violet|in violet|purple|violet", orange: "orange|amber", rose: "pink|rose|magenta", ochre: "yellow|gold|ochre|brown", graphite: "black|grey|gray|graphite",

  // -------------------------------------------------------------- tables
  table: "table|table of value|tabulate|value table|xy table|input output table|table for|set of value|tabular|work out some value|input and output",
  interval: "interval|step size|increment|spacing|step|gap|jump|step of|interval of|apart|subinterval",
  row: "row|entry|line in the table",
  finer: "smaller interval|smaller step|finer|finer step|closer together|more detail|more detailed|tighter|narrower interval|smaller gap|more row|more value|more point|denser|smaller increment|more closely spaced|shorter interval|higher resolution|smaller step size|step smaller|make the step smaller|interval smaller|make the interval smaller|go up in half|go up in quarter|go up in tenth|in half|half step|gap smaller",
  coarser: "bigger interval|bigger step|larger interval|larger step|coarser|further apart|fewer row|fewer value|less detail|wider interval|bigger gap|larger gap|bigger increment|fewer point|larger increment|longer interval",
  extend: "extend|go up to|go to|continue|continue to|up to|until|as far as|run to|go as far as|reach|stop at|end at|finish at|keep going|carry on|stretch the table|make the table end at|keep go|go on to|carry it on|go up as far as|carry|carry on to|longer|go further|continue on to|all the way to|all the way up to",
  begin: "start at|start from|begin at|begin from|go from",

  // ------------------------------------------------------ how an answer looks
  places: "decimal place|decimal point|dp|d p|place of decimal|place",
  figures: "significant figure|sig fig|sf|s f|significant digit",
  digits: "digit|decimal digit|precision|accuracy|precise|accurate|more exact|accurately|precisely",
  decimal: "decimal|decimal form|as a decimal|decimal number|floating point|numerically|number form|decimal value|approximate|approximately|approximation|rough|roughly|decimal answer|calculator form",
  percent: "percentage|percent|per cent|%",
  fraction: "as a fraction|fraction|fraction form|fractional form|exact fraction|as fraction|ratio form|in fraction|as a proper fraction|as a ratio",
  exact: "exact|exactly|exact form|exact value|surd form|as a surd|surd|not rounded|unrounded|in term of pi|exact answer|leave it exact|keep it exact|in term of root|unround|no decimal|without decimal|not a decimal|no rounding|without rounding",
  round: "round|round off|rounded|round to|correct to|to the nearest",
  more: "more|extra|additional|further|greater|increase the number of",
  fewer: "fewer|less|reduce the number of",

  // ---------------------------------------------- statistics and probability
  mean: "mean|average|arithmetic mean|mean value|averages|mean average|x bar|average out|average value|on average",
  median: "median|middle value|middle number|the middle one|halfway value|number be in the middle|value be in the middle|number in the middle|value in the middle|middle of the data|middle of the number|middle of the value|middle of the list|middle of these number|middle of my number|middle of my data",
  mode: "mode|modal|modal value|most common|most frequent|most often|most popular|appear most|occur most|come up most|appear most often|occur the most|appear the most|come up the most|crop up the most|crop up most|turn up most|occur most often|happen most|number appear most|value appear most",
  spread: "range of|range|spread|lowest to highest|smallest to biggest|smallest to largest|difference between the biggest and smallest|difference between the largest and smallest|difference between the highest and lowest|biggest minus smallest|largest minus smallest|highest minus lowest|difference between the maximum and minimum|spread out be they from lowest to highest|how spread out be they from lowest to highest",
  variance: "variance|var|mean square deviation|sigma squared|population variance|how much do they vary|how much they vary",
  deviation: "standard deviation|sd|std dev|std deviation|st dev|std|stdev|deviation|how spread out|spread out|sigma|standard dev|population standard deviation|average distance from the mean|how much do they vary as a standard deviation|spread as a standard deviation",
  quartile: "quartile|lower quartile|upper quartile|q1|q3|first quartile|third quartile|lower and upper quartile",
  iqr: "interquartile range|iqr|inter quartile range|interquartile",
  total: "sum|total|add up|sum up|add together|altogether|add them up|add all|sum of",
  count: "how many number|how many value|count|number of value|sample size|how many data point|how many",
  correlation: "correlation|correlation coefficient|correlate|correlated|pearson|pmcc|product moment|r value|how closely related|relationship between|linear relationship|linearly related|strongly related|how strongly related|how related|find r for|value of r for|how well do they correlate|how well correlated|link between|connection between|how linked|strength of the relationship|how strong be the relationship|how strong the relationship be",
  regression: "regression|regression line|line of best fit|best fit line|best fit|best fitting line|trend line|trendline|least square|least square line|linear fit|fit a line|line through the data|fit a straight line|fitted line|linear model|regression line of y on x|linear regression|which line fit|line that fit|best straight line|straight line through|best line through|line through these|line fit best",
  summary: "summary|summarise|statistic|five number summary|summary statistic|descriptive statistic|stat|statistical|key statistic",
  data: "data|number|dataset|data set|set|sample|list|observation|score|measurement|data point|these number|following|mark out of|reading|figure|value|result|mark",
  probability: "probability|chance|likelihood|odds|how likely|prob|likely|likelihood of|pr|proportion|what proportion|proportion of value|area under the normal curve|area under the bell curve",
  binomial: "binomial|binomial distribution|trial|success|binomially|bernoulli|b n p|probability of success|chance of success|independent trial|attempt",
  normaldist: "normal distribution|normally distributed|normal variable|gaussian|bell curve|normal|z|standard normal|normal curve|distributed normally",
  coin: "coin|head|tail|flip|toss|coin flip|coin toss",
  dice: "die|dice|six|roll",
  choose: "choose|chosen|choosing|picked|selected|combination|select|selection|pick|committee|choose from|ncr|nCr|how many combination|group of|team of|without order|order do not matter|different group|how many group|how many team|how many committee|many different group of|way to pick|way to select|way of choose|way of pick|way of select",
  permute: "permutation|arrange|arranging|arrangement|npr|nPr|how many way to arrange|in order|order matter|line up|arranged|way to arrange|seat|how many ordering|way to order|be put in order|put in order|order them|be ordered|finish first second and third|be lined up|ordered way|order these",
  ways: "way|how many way|number of way|different way",
  atleast: "at least|or more|no less than|no fewer than|a minimum of|greater than or equal to|not less than",
  atmost: "at most|or less|or fewer|no more than|up to|not more than|less than or equal to|a maximum of",
  morethan: "more than|greater than|over|above|bigger than|exceed|higher than|larger than",
  lessthan: "less than|fewer than|under|below|smaller than|lower than",
  exactly: "exactly|precisely|equal to|get|obtain",

  // -------------------------------------------- vectors, matrices, complex
  vector: "vector|vectors",
  dot: "dot product|scalar product|dot|inner product",
  crossproduct: "cross product|vector product|cross these|cross these together|cross them|cross them together|cross these two|perpendicular to both|vector perpendicular to both|right angle to both",
  magnitude: "magnitude|length of the vector|length|norm|size of the vector|how long|vector length|size|how big be this vector|how big be the vector|modulus of the vector|modulus of this vector|size of this vector|length of this vector",
  unit: "unit vector|normalise|normalised vector|direction vector|vector of length one|unit vector in this direction|unit vector in the same direction|unit vector in that direction|direction as a unit vector|unit length|unit vector along this|unit vector parallel to this|vector of length 1|length 1 vector|vector of length 1 in this direction|vector of length one in this direction|vector of length 1 in the same direction",
  angle: "angle|angle between|how many degree between|angle in between|angle made|how big be the angle|size of the angle|what angle do they make",
  distance: "distance|how far|how far apart|distance between|distance from|gap between|length between|length of the line|length of the line join|length of the line between|length of the line segment|length of the line from|how long be the line|how long be the line between|how long be the line join|how long be the line segment|how long be the segment|how long be the line from",
  midpoint: "midpoint|mid point|halfway|halfway point|middle point|middle of|half way|half way between|centre of the line|point in the middle|point be in the middle|middle of the line join|middle of the line|exactly between|in the middle between|point in between|point exactly between|centre point between|middle of these two|which point be in the middle|what point be in the middle|which point be halfway|what point be halfway",
  point: "point|points",
  modulus: "modulus|absolute value|mod|mod z|modulus of z|far from the origin|how far be it from the origin|how big be this complex number|how big be the complex number|size of this number|size of this complex number|size of the complex number|how big be this number",
  argument: "argument|arg|angle of the complex number|arg z|argument of z|angle do it make with the real axis|angle with the real axis|angle to the real axis|angle with the positive real axis|angle of this complex number|principal argument|angle it make with the real axis|angle from the real axis",
  conjugate: "conjugate|complex conjugate|z star|z bar|conjugate of z|flip the sign of the imaginary part|change the sign of the imaginary part",
  real: "real part|real component|re",
  imaginary: "imaginary part|imaginary component|im",
  polarform: "polar form|modulus argument form|mod arg form|trigonometric form|trig form|in term of r and theta|r and theta|mod arg|modulus argument|r cis theta",
  complex: "complex|complex number|imaginary number",
  matrix: "matrix|matrices",
  determinant: "determinant|det",
  inverse: "inverse|invert|inverse matrix|matrix that undo this|matrix that undoe this|undo this matrix|that undoe|reverse this matrix",
  inversefunction: "inverse function|inverse of the function|f inverse",
  transpose: "transpose|transposed|swap row and column|swap the row and column|swap row with column|swap the row with the column|flip the row and column|flip row and column|turn the row into column|row into column|make the row column|exchange row and column|exchange the row and column|interchange row and column",
  eigenvalue: "eigenvalue|eigen value|characteristic value|latent root|lambda for this matrix|lambda for the matrix|lambda",
  eigenvector: "eigenvector|eigen vector|characteristic vector|keep their direction|keep the same direction|do not change direction|direction do not change",
  trace: "trace|sum of the diagonal|diagonal sum",
  rank: "rank",

  // -------------------------------------------------- what isn't supported
  ode: "differential equation|ode|separate the variable|separation of variable|integrating factor|general solution of the differential equation|initial value problem|solve the de|first order differential equation|second order differential equation",
  hypothesis: "hypothesis|hypothesis test|significance|significance level|significance test|p value|null hypothesis|chi squared|chi square|t test|critical region|confidence interval|z test|anova",
  proof: "prove|proof|show that|by induction|contradiction|where do it come from|where do this come from|come from|deduce|derivation|justify|verify that|disprove",
  theory: "theorem|the quadratic formula|quadratic formula|formula for|rule|law|identity|pythagoras|axiom|lemma",
  why: "why|reason|explain why|meaning|what do it mean|explain what|intuition|purpose",
  taylor: "taylor|maclaurin|taylor series|maclaurin series|power series|series expansion|taylor polynomial|taylor expansion",
  numerical: "newton raphson|newton method|newton's method|bisection|iteration|iterate|iterative|fixed point iteration|secant method|euler method|euler's method|runge kutta|interval bisection|numerical method|simpson rule|simpson's rule|simpson",
  triangle: "triangle|sine rule|cosine rule|hypotenuse|opposite side|adjacent|sohcahtoa|law of sine|law of cosine|isosceles|equilateral",
  circle: "circle theorem|chord|sector|segment of a circle|arc length|circumference|inscribed|semicircle|cyclic quadrilateral|arc",
  polar: "polar curve|polar coordinate|polar graph|polar equation|polar",
  vectorcalculus: "divergence|curl|div|grad|line integral|surface integral|double integral|triple integral|flux|laplacian|stokes|green's theorem|partial derivative|multiple integral|partially differentiate|jacobian|spherical coordinate|cylindrical coordinate|spherical|cylindrical",
  transform: "laplace|laplace transform|fourier|fourier series|fourier transform|z transform",
  conditional: "conditional probability|given that|bayes|bayes theorem|probability tree|tree diagram|venn|venn diagram|mutually exclusive|independent event|conditional",
  distribution: "poisson|geometric distribution|exponential distribution|uniform distribution|t distribution|hypergeometric|cumulative",
  expected: "expected value|expectation|expected number",
  chart: "histogram|bar chart|box plot|boxplot|box and whisker|scatter plot|scatter graph|scatter diagram|pie chart|stem and leaf|cumulative frequency|dot plot|frequency polygon",
  locus: "locus|loci",
  construct: "construct a|bisector|perpendicular bisector|compass|protractor|tessellation|similar triangle|congruent|parallelogram|trapezoid shape|hexagon|pentagon|polygon",
} as const satisfies Record<string, string>;

export type Concept = keyof typeof LEXICON;

/** Words that carry the sentence and say nothing about what is wanted. */
const QUIET = new Set(
  (`a an the this that these those it its it's they them their there here i me my we us our you your he she of to in on at for from by with as and or but so if then than also too just now please is are be am was were been being
   do does did can could would will shall should may might must has have had let let's lets not any some all each every both other bit little really actually exactly simply quite very only still already even yet
   ok okay well right kindly quickly maybe perhaps would like able help thanks thank like about into onto out off over through within along via per again first next lastly finally same current whole full
   hey hi hello um uh er erm hmm oh hm mathlab want's i'd i'm i'll you'd you'll we'd we'll we're there's that's what's where's how's who's isn't doesn't don't can't won't wanna gonna gotta kinda sort kind of type around near which's its' itself own using possible actual actually certain particular specific given correct proper properly ever always both simply basically literally together two else going happen happens happening thing things stuff bits solid shape something exactly case instead nearest back best whether everywhere everything much many away bracket brackets absolute overall when's bit part form term terms fully completely totally entirely properly side sides sir miss new`)
    .split(/\s+/),
);

const IRREGULAR: Record<string, string> = {
  axes: "axis", axis: "axis", maxima: "maximum", minima: "minimum", extrema: "extrema", vertices: "vertex", matrices: "matrix", found: "find", drawn: "draw", drew: "draw", shown: "show", made: "make", given: "give", gave: "give", got: "get",
  gotten: "get", goes: "go", went: "go", gone: "go", does: "do", did: "do", done: "do", doing: "do", going: "go", using: "use", is: "be", are: "be", was: "be", were: "be", been: "be", being: "be", am: "be", has: "have", had: "have", having: "have", taken: "take", took: "take",
  written: "write", wrote: "write", came: "come", met: "meet", cutting: "cut", hitting: "hit", getting: "get", putting: "put", series: "series", statistics: "statistic", stats: "stat", dice: "dice", flipped: "flip", less: "less", lies: "lie",
  fell: "fall", rose: "rise", risen: "rise", grew: "grow", grown: "grow", spun: "spin", swung: "swing", chosen: "choose", known: "know", seen: "see", saw: "see", analyse: "analyse", calculus: "calculus", us: "us", its: "its", this: "this", yes: "yes",
  heading: "heading", limits: "limits", bounds: "bound", zeros: "zeros", zeroes: "zeros", mode: "mode", modes: "mode", model: "model", modal: "modal", numeric: "numerically", needed: "need", hidden: "hide", bent: "bend", "n't": "not", ways: "way", mean: "mean", means: "mean", meaning: "meaning", setting: "setting",
};

/** British spellings for American ones, so that either matches. */
export const british = (word: string): string =>
  word.replace(/^(anal|catal|paral)yz/, "$1ys").replace(/iz(e|ed|es|ing|er|ation|ations)$/, "is$1").replace(/^(re|un)?color/, "$1colour").replace(/^center/, "centre").replace(/^gray/, "grey").replace(/^(neighbo|behavio)r(?!u)/, "$1ur").replace(/^modeling$/, "modelling");

/** A crude stem. It only has to come out the same for the same word. */
export function stem(written: string): string {
  const word = british(written.toLowerCase().replace(/'s$/, ""));
  const known = IRREGULAR[word];
  // "Made" has to come out as "make" does.
  if (known) return known.length > 3 && /e$/.test(known) && !Object.hasOwn(IRREGULAR, known) ? known.slice(0, -1) : known;
  if (word.length <= 3) return word;
  let s = word;
  if (/ies$/.test(s) && s.length > 4) s = s.replace(/ies$/, "y");
  else if (/(?:[sxz]|ch|sh)es$/.test(s)) s = s.slice(0, -2);
  else if (/s$/.test(s) && !/(?:ss|us|is)$/.test(s)) s = s.slice(0, -1);
  if (/[aeiouy].*ing$/.test(s.slice(0, -3) + "ing") && /[aeiouy]/.test(s.slice(0, -3)) && /ing$/.test(s) && s.length > 5) s = s.slice(0, -3);
  else if (/ied$/.test(s) && s.length > 4) s = s.replace(/ied$/, "y");
  else if (/ed$/.test(s) && /[aeiouy]/.test(s.slice(0, -2)) && s.length > 4) s = s.slice(0, -2);
  if (/([bdfgklmnprst])\1$/.test(s) && s.length > 4) s = s.slice(0, -1);
  if (/e$/.test(s) && s.length > 3) s = s.slice(0, -1);
  return s;
}

interface Phrase {
  stems: string[];
  concept: Concept;
}
const BY_FIRST = new Map<string, Phrase[]>();
/** Every word in the lexicon as it is written there, for putting spellings right. */
export const KNOWN_WORDS = new Set<string>();
const KNOWN_STEMS = new Set<string>();
/** "Multiplied" is known where "multiply" is. */
export const isKnown = (word: string): boolean => KNOWN_WORDS.has(word) || KNOWN_STEMS.has(stem(word));
for (const [concept, phrases] of Object.entries(LEXICON) as [Concept, string][]) {
  for (const phrase of phrases.split("|").map((p) => p.trim()).filter(Boolean)) {
    const words = phrase.toLowerCase().split(/[\s/-]+/);
    for (const word of words) if (word.length > 3) KNOWN_WORDS.add(word);
    const stems = words.map(stem);
    for (const each of stems) KNOWN_STEMS.add(each);
    const list = BY_FIRST.get(stems[0]!) ?? [];
    list.push({ stems, concept });
    BY_FIRST.set(stems[0]!, list);
  }
}
for (const list of BY_FIRST.values()) list.sort((a, b) => b.stems.length - a.stems.length);

export interface Match {
  length: number;
  concepts: Concept[];
}
const SKIPPED = new Set(["the", "a", "an", "of", "it", "its", "this", "that", "these", "them", "my"]);
/**
 * The ideas that the words from `at` could stand for, taking the longest phrase.
 * Small words that the phrase doesn't have are passed over, so "complete the
 * square" also matches "complete its square".
 */
export function matchAt(stems: readonly string[], at: number): Match | null {
  let best: Match | null = null;
  for (const phrase of BY_FIRST.get(stems[at]!) ?? []) {
    if (best && phrase.stems.length < best.length) break;
    let i = at;
    let fits = true;
    for (const wanted of phrase.stems) {
      while (i > at && stems[i] !== wanted && SKIPPED.has(stems[i]!)) i += 1;
      if (stems[i] !== wanted) { fits = false; break; }
      i += 1;
    }
    if (!fits) continue;
    if (best && i - at < best.length) continue;
    if (best && i - at === best.length) best.concepts.push(phrase.concept);
    else best = { length: i - at, concepts: [phrase.concept] };
  }
  return best && { length: best.length, concepts: [...new Set(best.concepts)] };
}

const QUIET_STEMS = new Set([...QUIET].map(stem));
export const isQuiet = (word: string): boolean => QUIET.has(word) || QUIET_STEMS.has(stem(word));

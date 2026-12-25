import { z } from "zod";
import { MOST_STRIPS, MOST_TERMS, SHAPES, SIZE, SPEED } from "@/lib/notebook/figures";

/**
 * Everything Claude can ask MathLab to do. The server describes these to Claude
 * and the browser checks each request against the same schema before acting, so
 * the two can't drift apart.
 */
const text = (description: string) => z.string().describe(description);
const maybe = (description: string) => z.string().nullable().describe(description);

const EXPRESSION =
  "A block id (blk_…), one expression in a block (blk_…#2), a result id (res_1) or one part of a result (res_1.2). Use LaTeX only for something that exists nowhere yet. Never retype an expression that has an id.";
const expression = text(EXPRESSION);
const variable = maybe("The letter to work in, or null if the expression makes it plain.");
const after = maybe("Id of the block to place it after, or null for the natural place: below what it came from.");

const define = <S extends z.ZodObject>(kind: "maths" | "read" | "write" | "talk", label: string, description: string, input: S, strict = true) => ({ kind, label, description, input, strict });
/**
 * A tool whose settings may be left out. Strict schemas allow few of those, so
 * Claude isn't held to this one and the check in the browser is what counts.
 */
const open = <S extends z.ZodObject>(kind: "read" | "write", label: string, description: string, input: S) => define(kind, label, description, input, false);

// Shared by making a figure and changing one, so that a setting means the same in both.
const length = z.number().min(SIZE.min).max(SIZE.max).optional();
const settings = {
  title: z.string().max(200).optional().describe("A short title. Usually left out."),
  parameters: z.array(z.strictObject({ symbol: z.string().regex(/^[a-zA-Z]$/), value: z.number() })).max(6).optional().describe("Values for letters in the expression other than its variable. Each gets a slider. Those left out are 1."),
  sum: {
    view: z.enum(["terms", "partial-sums", "geometric"]).optional().describe("terms draws a bar for each term. partial-sums draws the running total. geometric arranges squares into a shape, for sums of k, odd numbers, squares and halves only."),
    terms_added: z.number().int().min(0).max(MOST_TERMS).nullable().optional().describe("How many terms are added so far. null for all."),
    speed: z.number().min(SPEED.min).max(SPEED.max).optional().describe("Terms a second when playing."),
  },
  strips: {
    method: z.enum(["none", "left", "right", "midpoint", "trapezium"]).optional().describe("How to approximate the area. none shows only the exact region."),
    strips: z.number().int().min(1).max(MOST_STRIPS).optional().describe("Number of rectangles or trapeziums."),
  },
  sizes: { radius: length, height: length, width: length.describe("Also the side of a cube."), length },
  solid: {
    position: z.array(z.number().min(-1000).max(1000)).length(3).optional().describe("Centre, as [x, y, z]."),
    rotation: z.array(z.number().min(-360).max(360)).length(3).optional().describe("Degrees about the x, y and z axes."),
    cross_section: z.number().min(0).nullable().optional().describe("Height above the base at which to cut the solid open. null for no cut. Half way is the usual choice."),
  },
  turning: {
    axis: z.enum(["x", "y"]).optional(),
    angle: z.number().min(0).max(360).optional().describe("Degrees turned. 360 for the whole solid."),
    slice: z.number().min(0).max(1).nullable().optional().describe("Where a disc or shell is picked out, from 0 at the lower limit to 1 at the upper. null for none."),
  },
  ranges: {
    x_range: z.array(z.number()).length(2).optional().describe("[least, greatest]"),
    y_range: z.array(z.number()).length(2).optional().describe("[least, greatest]"),
  },
  scene: {
    view_from: z.enum(["usual", "front", "side", "above"]).optional(),
    show_axes: z.boolean().optional(), show_grid: z.boolean().optional(),
  },
};
const placeAfter = z.string().optional().describe("Id of the block to place it after. Leave out for the natural place.");
const figureId = z.string().describe("Id of a visualisation block.");

export const tools = {
  // ------------------------------------------------------------- maths
  transform_expression: define("maths", "Rewriting the expression", "Simplify, expand or factorise an expression, or both sides of an equation.", z.strictObject({
    expression, into: z.enum(["simplified", "expanded", "factorised"]),
  })),
  substitute: define("maths", "Substituting", "Put values or expressions in place of letters. Also evaluates a function at a point.", z.strictObject({
    expression,
    values: z.array(z.strictObject({ symbol: text("The letter to replace."), value: text(`What to put in its place, as LaTeX or an id.`) })),
  })),
  evaluate: define("maths", "Calculating", "Work out the value of an expression that has no unknown letters: arithmetic, sums, products, factorials, definite integrals, matrices.", z.strictObject({
    expression, angle_unit: z.enum(["radians", "degrees"]).describe("How to read angles. Radians unless the person uses degrees."),
  })),
  solve: define("maths", "Solving", "Solve an equation, rearrange a formula for a letter, or solve several equations together. An expression without an equals sign is solved as equal to 0. Inequalities and differential equations are not supported.", z.strictObject({
    equations: z.array(text(EXPRESSION)).describe("One equation, or up to six to solve together."),
    variables: z.array(z.string()).describe("Letters to solve for. Empty if the equation has only one."),
  })),
  differentiate: define("maths", "Differentiating", "Differentiate a function or expression. For an equation in x and y, finds dy/dx implicitly.", z.strictObject({
    expression, variable,
    order: z.number().describe("1 for the first derivative, up to 6."),
    at: maybe("A value to evaluate the derivative at, or null for the formula."),
  })),
  derivative_steps: define("maths", "Working through the derivative", "Differentiate and list the rule used at each step, with each intermediate derivative. Use this before explaining how or why a derivative has its form.", z.strictObject({ expression, variable })),
  integrate: define("maths", "Integrating", "Find an antiderivative, or a definite integral when both limits are given.", z.strictObject({
    expression, variable, from: maybe("Lower limit, or null for an indefinite integral. Use -\\infty if needed."), to: maybe("Upper limit, or null."),
  })),
  find_limit: define("maths", "Finding the limit", "Find a limit at a number or at infinity.", z.strictObject({
    expression, variable, approaches: text("The value approached, such as 0 or \\infty."), side: z.enum(["both", "left", "right"]),
  })),
  analyse_function: define("maths", "Analysing the function", "Find one aspect of a function of one variable. stationary_points also classifies each point.", z.strictObject({
    expression, variable,
    aspect: z.enum(["domain", "range", "intercepts", "stationary_points", "monotonicity", "asymptotes", "symmetry"]),
  })),
  compare_functions: define("maths", "Comparing", "Say whether two functions are equal, where their graphs meet, and what transformation takes the first graph to the second.", z.strictObject({
    first: expression, second: expression, variable,
  })),
  make_table: define("maths", "Making a table", "Tabulate up to six expressions at evenly spaced values. Add it to the page with add_table.", z.strictObject({
    expressions: z.array(text(EXPRESSION)), variable,
    from: z.number(), to: z.number(), rows: z.number().describe("Number of values, from 2 to 50, counting both ends."),
  })),
  matrix: define("maths", "Working with matrices", "Matrix operations, up to 6 × 6. multiply and add take two matrices, the others one.", z.strictObject({
    operation: z.enum(["determinant", "inverse", "transpose", "multiply", "add", "eigenvalues", "trace", "rank"]),
    matrices: z.array(text(EXPRESSION)),
  })),

  // -------------------------------------------------------------- read
  read_page: define("read", "Reading a page", "Read another page of this notebook. The current page is already in the context.", z.strictObject({ page_id: text("From the list of pages.") })),
  read_block: define("read", "Reading a block", "Read the full contents of a block that is shortened in the context.", z.strictObject({ block_id: z.string() })),

  // ------------------------------------------------------------- write
  add_equation: define("write", "Adding to the page", "Add a result to the page as an equation. Pass the result id, so that it is copied exactly. LaTeX is only for a statement the person dictated or a formula being quoted.", z.strictObject({
    source: text("A result id, or LaTeX."), after_block_id: after,
  })),
  add_calculation: define("write", "Adding to the page", "Add a live calculation, which shows its value and can be edited.", z.strictObject({ expression, after_block_id: after })),
  add_graph: define("write", "Drawing the graph", "Add a graph. It can hold functions, equations in x and y, and points. Give points by the ids of a result's parts.", z.strictObject({
    expressions: z.array(text(EXPRESSION)).describe("Up to 12 things to draw."),
    x_range: z.array(z.number()).nullable().describe("[least, greatest] value of x to show, or null to choose automatically."),
    after_block_id: after,
  })),
  add_to_graph: define("write", "Adding to the graph", "Draw more on a graph that is already on the page, without changing what is there.", z.strictObject({
    graph_block_id: z.string(), expressions: z.array(text(EXPRESSION)),
  })),
  add_table: define("write", "Adding to the page", "Add a table made by make_table.", z.strictObject({ result_id: z.string(), after_block_id: after })),
  add_text: define("write", "Writing on the page", "Write text on the page. Only when the person asked for text or an explanation to be put there. Otherwise give explanations with finish.", z.strictObject({
    kind: z.enum(["text", "heading", "explanation", "definition", "theorem", "proof", "example", "remark"]),
    markdown: text("Paragraphs, lists, **bold**, *italic*, and maths between $ signs."),
    about: z.array(z.string()).describe("Ids of the blocks or results it is about. May be empty."),
    after_block_id: after,
  })),

  // --------------------------------------------------- visualisations
  create_summation: open("write", "Drawing the sum", "Add an interactive picture of a sum being added up, with its total, or of an infinite series with its partial sums and what is known about convergence.", z.strictObject({
    sum: text("Id of an expression that is a sum, or the sum as LaTeX, such as \\sum_{k=1}^{10}k^2. Use \\infty for an infinite series."),
    terms: z.number().int().min(1).max(MOST_TERMS).optional().describe("How many terms to draw, for an infinite series or a sum up to a letter. 20 and 10 if left out."),
    ...settings.sum, title: settings.title, after_block_id: placeAfter,
  })),
  create_integral: open("write", "Drawing the area", "Add an interactive picture of the area under a curve: the exact integral, and rectangles or trapeziums that approximate it.", z.strictObject({
    function: text(`${EXPRESSION} A definite integral also gives the limits.`),
    from: z.string().optional().describe("Lower limit as LaTeX. Needed unless the function is a definite integral."),
    to: z.string().optional().describe("Upper limit as LaTeX."),
    ...settings.strips, parameters: settings.parameters, title: settings.title, after_block_id: placeAfter,
  })),
  create_solid: open("write", "Drawing the solid", "Add an interactive 3D solid with its volume and surface area worked out. A cuboid needs length, width and height; a cylinder or cone needs radius and height; a sphere needs radius; a cube needs width; a plane needs length and width.", z.strictObject({
    shape: z.enum(SHAPES), ...settings.sizes, ...settings.solid, ...settings.scene, title: settings.title, after_block_id: placeAfter,
  })),
  create_revolution: open("write", "Turning the region", "Add the 3D solid made by turning the region under a curve about an axis, with its volume. Use this for “rotate this region” and for making a graph of y = f(x) three-dimensional.", z.strictObject({
    function: text(`${EXPRESSION} A definite integral also gives the limits.`),
    from: z.string().optional().describe("Lower limit as LaTeX. Needed unless the function is a definite integral or comes from a visualisation that has limits."),
    to: z.string().optional().describe("Upper limit as LaTeX."),
    ...settings.turning, parameters: settings.parameters, ...settings.scene, title: settings.title, after_block_id: placeAfter,
  })),
  create_surface: open("write", "Drawing the surface", "Add a 3D surface z = f(x, y).", z.strictObject({
    function: expression, ...settings.ranges, parameters: settings.parameters, ...settings.scene, title: settings.title, after_block_id: placeAfter,
  })),
  update_visualisation: open("write", "Changing the visualisation", "Change a visualisation that is already on the page: its limits, number of rectangles, radius, cross-section and so on. Everything not mentioned stays as it is. Always use this, and never a create tool, when the person wants an existing one to be different. Needs no confirmation.", z.strictObject({
    block_id: figureId,
    expression: z.string().optional().describe("A new term, function or surface, as an id or LaTeX. Only if it should change."),
    from: z.string().optional().describe("New lower limit: LaTeX, or a whole number for a sum."),
    to: z.string().optional().describe("New upper limit: LaTeX, or a whole number for a sum. For a series, the last term drawn."),
    infinite: z.boolean().optional().describe("Whether a sum goes on for ever."),
    ...settings.sum, ...settings.strips,
    shape: z.enum(SHAPES).optional(), ...settings.sizes, ...settings.solid,
    ...settings.turning, ...settings.ranges, parameters: settings.parameters, ...settings.scene, title: settings.title,
  })),
  control_visualisation: define("write", "Playing the visualisation", "Play, pause or reset the animation of a visualisation: terms adding up, strips increasing, a cut sweeping through a solid, or a region turning. step_forward and step_back move a sum by one term.", z.strictObject({
    block_id: figureId, action: z.enum(["play", "pause", "reset", "step_forward", "step_back"]),
  }), false),
  read_visualisation: define("read", "Reading the visualisation", "Get a visualisation's settings and everything worked out from them: terms and partial sums, convergence, signed and geometric area, the error of each approximation, volumes. Use it before explaining or answering a question about one.", z.strictObject({ block_id: figureId }), false),
  link_visualisation: define("write", "Linking", "Link a visualisation to the block whose mathematics it shows. Those made from a block's id are linked already.", z.strictObject({
    block_id: figureId, source_block_id: z.string(),
  }), false),
  move_block: define("write", "Moving the block", "Move a block on the current page.", z.strictObject({
    block_id: z.string(), after_block_id: maybe("Id of the block it should follow, or null for the top of the page."),
  })),
  update_block: define("write", "Asking about a change", "Replace the contents of an existing block. Only when the person clearly asks to change or replace it. They are asked to confirm.", z.strictObject({
    block_id: z.string(),
    source: text("The new contents: a result id or LaTeX for an equation or calculation, Markdown for text."),
  })),
  delete_block: define("write", "Asking about a deletion", "Delete a block. Only when the person asks. They are asked to confirm.", z.strictObject({ block_id: z.string() })),

  // -------------------------------------------------------------- talk
  ask_person: define("talk", "Waiting for your answer", "Ask one short question when the request has several plausible meanings and choosing wrongly would matter. The answer comes back as the result.", z.strictObject({
    question: text("One sentence. Maths between $ signs."),
    options: z.array(z.strictObject({
      label: text("Short. Maths between $ signs."),
      block_id: maybe("The block this option refers to, or null."),
    })).describe("Two to five likely answers, or empty if they can't be listed."),
  })),
  finish: define("talk", "Finishing", "End the command. Always the last call. May be sent together with the actions it reports on; it takes effect only if they succeed.", z.strictObject({
    message: text("One or two sentences saying what was found or done, or why it couldn't be. Maths between $ signs."),
    explanation: maybe("An explanation in Markdown, when one was asked for. The person can add it to the page. Otherwise null."),
    about: z.array(z.string()).describe("Ids of the blocks or results that the message and explanation are about."),
  })),
} as const;

export type ToolName = keyof typeof tools;
export type ToolInput<N extends ToolName> = z.infer<(typeof tools)[N]["input"]>;
export const isToolName = (name: string): name is ToolName => Object.hasOwn(tools, name);

/** Tool definitions in the form the Claude API takes. */
export const toolSpecs = (allowStrict = true) =>
  Object.entries(tools).map(([name, { description, input, strict }]) => {
    const { $schema: _, ...schema } = z.toJSONSchema(input) as Record<string, unknown>;
    return { name, description, ...(strict && allowStrict ? { strict: true } : {}), input_schema: schema as { type: "object" } & Record<string, unknown> };
  });

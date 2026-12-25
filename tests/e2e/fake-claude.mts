import { createServer } from "node:http";

/**
 * Stands in for the Claude API in end-to-end tests. It plays one scripted
 * reader of instructions: it finds ids in the context it is sent and answers
 * with tool calls. It proves that everything around Claude works. It says
 * nothing about how well Claude itself chooses, which tests/live covers.
 */
interface Block { type: string; id?: string; name?: string; input?: unknown; text?: string; content?: string; is_error?: boolean }
interface Message { role: "user" | "assistant"; content: string | Block[] }

let calls = 0;
const call = (name: string, input: object): Block => ({ type: "tool_use", id: `toolu_${(calls += 1)}`, name, input });
const finish = (message: string, explanation: string | null = null, about: string[] = []) => call("finish", { message, explanation, about });
const derive = (expression: string) => call("differentiate", { expression, variable: null, order: 1, at: null });
const add = (source: string) => call("add_equation", { source, after_block_id: null });
const graph = (expressions: string[]) => call("add_graph", { expressions, x_range: null, after_block_id: null });

interface Scene {
  context: string;
  /** Id of the selected block, or of the last result. */
  target: string;
  /** Text of every result so far, by exchange. */
  results: string[][];
  turn: number;
}
type Reply = Block[] | { status: number; type: string } | "hang";

const resultId = (scene: Scene, turn = scene.turn - 1) => /"result_id":"(res_\d+)"/.exec(scene.results[turn]!.join())![1]!;

/** The visualisation on the page, whether it was there already or was just made. */
const figure = (s: Scene) => /"added":"(blk_\w+)"/.exec(s.results.flat().join())?.[1] ?? /(blk_\w+) (?:3D solid|integral visualisation|summation visualisation)/.exec(s.context)![1]!;

const SCRIPT: [RegExp, (scene: Scene) => Reply][] = [
  [/^differentiate this$/i, (s) => {
    const functions = [...s.context.matchAll(/(blk_\w+) equation: ([fgh][^=\n]*=.*)$/gm)];
    if (!s.target && functions.length > 1 && s.turn === 0) {
      return [call("ask_person", { question: "Which function should be differentiated?", options: functions.map(([, id, latex]) => ({ label: `$${latex}$`, block_id: id })) })];
    }
    const chosen = s.target || /blk_\w+/.exec(s.results[0]?.join() ?? "")?.[0] || functions[0]![1]!;
    if (!s.results.flat().some((r) => r.includes("result_id"))) return [derive(chosen)];
    if (s.results.at(-1)!.join().includes("result_id")) return [add(resultId(s)), finish("The derivative is on the page.")];
    return [finish("Done.")];
  }],
  [/^plot it$/i, (s) => [graph([s.target]), finish("Plotted.")]],
  [/^explain why/i, (s) => s.turn === 0
    ? [call("derivative_steps", { expression: /(blk_\w+) equation: f/.exec(s.context)![1]!, variable: null })]
    : [finish("The power rule gives each term.", "Apply the **power rule** to each term:\n\n1. $x^3$ becomes $3x^2$\n2. $-3x$ becomes $-3$\n\nThe derivative is $3x^2-3$.", [resultId(s)])]],
  [/^find the stationary points$/i, (s) => s.turn === 0 ? [call("analyse_function", { expression: s.target, variable: null, aspect: "stationary_points" })] : [add(resultId(s)), finish("There are two.")]],
  [/show the points/i, (s) => {
    const points = [...s.context.matchAll(/(res_\d+) analyse_function/g)].at(-1)![1]!;
    return [graph([/(blk_\w+) equation: f/.exec(s.context)![1]!, points]), finish("The points are marked on the graph.")];
  }],
  [/^integrate x squared$/i, (s) => s.turn === 0 ? [call("integrate", { expression: "x^2", variable: "x", from: null, to: null })] : [add(resultId(s)), finish("Integrated.")]],
  [/^solve a differential/i, () => [finish("MathLab can’t solve differential equations yet.")]],
  [/^create a sphere/i, (s) => s.turn === 0 ? [call("create_solid", { shape: "sphere", radius: 4 })] : [finish("The sphere has volume $\\frac{256\\pi}{3}$.")]],
  [/^change its radius/i, (s) => s.turn === 0 ? [call("update_visualisation", { block_id: figure(s), radius: 6 })] : [finish("The radius is now 6.")]],
  [/^visualise the area/i, (s) => s.turn === 0 ? [call("create_integral", { function: s.target, from: "0", to: "2", method: "left", strips: 10 })] : [finish("The area is shown.")]],
  [/^make it 100/i, (s) => s.turn === 0 ? [call("update_visualisation", { block_id: figure(s), strips: 100 })] : [finish("There are 100 rectangles now.")]],
  [/^visualise this summation/i, (s) => s.turn === 0 ? [call("create_summation", { sum: s.target })] : [call("control_visualisation", { block_id: figure(s), action: "reset" }), call("control_visualisation", { block_id: figure(s), action: "step_forward" }), finish("One term is added.")]],
  [/^solve the inequality/i, (s) => s.turn === 0 ? [call("solve", { equations: ["x^2<4"], variables: ["x"] })] : [finish("Inequalities aren’t supported yet, so nothing was added.")]],
  [/^delete this$/i, (s) => s.turn === 0 ? [call("delete_block", { block_id: s.target })] : [finish(s.results[0]!.join().includes('"deleted":') ? "Deleted." : "Nothing was deleted.")]],
  [/^table$/i, (s) => s.turn === 0 ? [call("make_table", { expressions: ["x^2"], variable: "x", from: -2, to: 2, rows: 5 })] : [call("add_table", { result_id: resultId(s), after_block_id: null }), finish("Added a table.")]],
  [/^overload$/i, () => ({ status: 400, type: "invalid_request_error" })],
  [/^wait$/i, () => "hang"],
];

export function startFakeClaude(port: number) {
  return createServer((request, response) => {
    let text = "";
    request.on("data", (d) => (text += d));
    request.on("end", () => {
      const send = (status: number, body: object) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
      if (request.method === "GET") {
        return send(200, { id: "claude-opus-5-6", type: "model", display_name: "Claude Opus 5.6", created_at: "2026-01-01T00:00:00Z" });
      }
      const { messages, model } = JSON.parse(text) as { messages: Message[]; model: string };
      const first = messages[0]!.content as string;
      const instruction = /<instruction>\n([\s\S]*)\n<\/instruction>/.exec(first)![1]!.trim();
      const context = /<notebook>\n([\s\S]*)\n<\/notebook>/.exec(first)![1]!;
      const results = messages.slice(1).filter((m) => m.role === "user").map((m) => (m.content as Block[]).map((b) => b.content ?? ""));
      const target = /^\d+\. (blk_\w+) .*\[SELECTED\]$/m.exec(context)?.[1] ?? [...context.matchAll(/^ {2}(res_\d+) /gm)].at(-1)?.[1] ?? "";
      let reply: Reply;
      try {
        reply = SCRIPT.find(([pattern]) => pattern.test(instruction))?.[1]({ context, target, results, turn: results.length }) ?? [finish("I don’t know that one.")];
      } catch (error) {
        // A mistake in the script fails its own test and not the others.
        console.error("The script doesn’t fit", instruction, results, error);
        reply = [finish("The test script failed.")];
      }
      if (reply === "hang") return;
      if (!Array.isArray(reply)) return send(reply.status, { type: "error", error: { type: reply.type, message: "fake" } });
      send(200, {
        id: `msg_${calls}`, type: "message", role: "assistant", model, stop_reason: "tool_use", stop_sequence: null, content: reply,
        usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 4000, cache_creation_input_tokens: 0 },
      });
    });
  }).listen(port, "127.0.0.1");
}

if (process.argv[1]?.includes("fake-claude")) startFakeClaude(Number(process.argv[2]));

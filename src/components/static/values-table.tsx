import { MathStatic } from "@/components/math/math-static";

export function ValuesTable({ columns, rows }: { columns: string[]; rows: string[][] }) {
  return (
    <table className="border-collapse text-[17px] tabular-nums">
      <thead>
        <tr>
          {columns.map((column, i) => (
            <th key={i} scope="col" className="border-b border-line-strong px-4 py-1.5 text-right font-normal first:pl-1">
              <MathStatic latex={column} />
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, r) => (
          <tr key={r}>
            {row.map((cell, c) => (
              <td key={c} className="border-b border-line px-4 py-1 text-right first:pl-1">
                <MathStatic latex={cell} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
